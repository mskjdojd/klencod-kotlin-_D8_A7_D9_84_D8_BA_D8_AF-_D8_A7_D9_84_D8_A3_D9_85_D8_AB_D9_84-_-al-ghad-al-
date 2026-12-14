import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import express, { type NextFunction, type Request, type Response } from 'express';
import {
  createNotification,
  db,
  getActiveApprovedStaffCount,
  getStaffUserIds,
  getSystemAdminIds,
  logAudit,
  MAX_DIRECTOR_ACCOUNTS,
  seedInitialSchoolRecords,
} from './server/db.ts';
import {
  hashCode,
  hashPassword,
  hasTriPartName,
  isValidEmail,
  isValidGrade,
  isValidSchoolPassword,
  isValidSection,
  normalizeArabic,
  PASSWORD_POLICY_MESSAGE,
  resolveSafeUploadPath,
  saveValidatedAttachment,
  signSessionToken,
  verifyPassword,
  verifySessionToken,
} from './server/security.ts';
import { pushEventToParents, pushEventToStaff, pushEventToUser, registerSseClient } from './server/sse.ts';

dotenv.config();

interface AuthUser {
  id: number;
  email: string;
  role: 'system_admin' | 'school_admin' | 'parent';
  fullName: string;
  phone: string | null;
  studentId: number | null;
}

declare global {
  namespace Express {
    interface Request {
      authUser?: AuthUser;
    }
  }
}

function parseCookies(cookieHeader?: string): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) return result;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = decodeURIComponent(part.slice(idx + 1).trim());
    result[key] = val;
  }
  return result;
}

function isSameOriginMutation(req: Request): boolean {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return true;
  const host = (req.headers['x-forwarded-host'] || req.headers.host || '').toString().split(',')[0].trim();
  const origin = req.headers.origin;
  if (origin) {
    try {
      const originHost = new URL(origin).host;
      return originHost === host;
    } catch {
      return false;
    }
  }
  const referer = req.headers.referer;
  if (referer) {
    try {
      const refHost = new URL(referer).host;
      return refHost === host;
    } catch {
      return false;
    }
  }
  return req.headers['x-requested-with'] === 'XMLHttpRequest';
}

function setSessionCookie(res: Response, token: string): void {
  const isProdHttps = process.env.NODE_ENV === 'production' || Boolean(process.env.APP_URL?.startsWith('https://'));
  res.cookie('alghad_session', token, {
    httpOnly: true,
    secure: isProdHttps,
    sameSite: isProdHttps ? 'none' : 'lax',
    partitioned: isProdHttps,
    path: '/',
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });
}

function clearSessionCookie(res: Response): void {
  const isProdHttps = process.env.NODE_ENV === 'production' || Boolean(process.env.APP_URL?.startsWith('https://'));
  res.clearCookie('alghad_session', {
    httpOnly: true,
    secure: isProdHttps,
    sameSite: isProdHttps ? 'none' : 'lax',
    partitioned: isProdHttps,
    path: '/',
  });
}

function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;
  let token = '';
  let usedCookie = false;

  if (authHeader && authHeader.startsWith('Bearer ')) {
    token = authHeader.slice(7).trim();
  } else {
    const cookies = parseCookies(req.headers.cookie);
    if (cookies.alghad_session) {
      token = cookies.alghad_session;
      usedCookie = true;
    }
  }

  if (!token) {
    res.status(401).json({ error: 'يرجى تسجيل الدخول للوصول إلى هذه الخدمة.' });
    return;
  }

  if (usedCookie && !isSameOriginMutation(req)) {
    res.status(403).json({ error: 'تم رفض الطلب لأسباب أمنية.' });
    return;
  }

  const payload = verifySessionToken(token);
  if (!payload) {
    res.status(401).json({ error: 'انتهت صلاحية الجلسة، يرجى إعادة تسجيل الدخول.' });
    return;
  }

  const user = db
    .prepare(`SELECT id, email, role, approval_status, full_name, phone, is_active FROM users WHERE id = ?`)
    .get(payload.userId) as
    | {
        id: number;
        email: string;
        role: 'system_admin' | 'school_admin' | 'parent';
        approval_status: 'approved' | 'pending' | 'rejected';
        full_name: string;
        phone: string | null;
        is_active: number;
      }
    | undefined;

  if (!user || user.is_active !== 1) {
    res.status(401).json({ error: 'الحساب غير نشط أو غير موجود.' });
    return;
  }

  if (user.role === 'school_admin' && user.approval_status !== 'approved') {
    res.status(403).json({ error: 'حساب الإدارة بانتظار موافقة الرئيس (صاحب جميع المسؤوليات) أو غير معتمد.' });
    return;
  }

  let studentId: number | null = null;
  if (user.role === 'parent') {
    const student = db.prepare(`SELECT id FROM students WHERE parent_user_id = ?`).get(user.id) as { id: number } | undefined;
    studentId = student?.id ?? null;
  }

  req.authUser = {
    id: user.id,
    email: user.email,
    role: user.role,
    fullName: user.full_name,
    phone: user.phone,
    studentId,
  };
  next();
}

function requireRole(...roles: Array<'system_admin' | 'school_admin' | 'parent'>) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.authUser) {
      res.status(401).json({ error: 'غير مصرح بالدخول.' });
      return;
    }
    if (!roles.includes(req.authUser.role)) {
      res.status(403).json({ error: 'لا تملك الصلاحية الكافية لتنفيذ هذا الإجراء.' });
      return;
    }
    next();
  };
}

function getStudentRow(studentId: number) {
  return db
    .prepare(
      `SELECT s.id, s.full_name as fullName, s.grade, s.section, s.avatar_url as avatarUrl,
              s.parent_user_id as parentUserId, s.created_at as createdAt,
              u.full_name as parentName, u.email as parentEmail, u.phone as parentPhone,
              u.is_active as isActive, u.locked_until as lockedUntil
       FROM students s
       JOIN users u ON u.id = s.parent_user_id
       WHERE s.id = ?`
    )
    .get(studentId) as Record<string, unknown> | undefined;
}

function escapeCsvCell(value: unknown): string {
  const str = value === null || value === undefined ? '' : String(value);
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${safe.replace(/"/g, '""')}"`;
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '8mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', app: 'Al-Ghad Al-Amthal' });
  });

  // Bootstrap status for initial System Admin setup
  app.get('/api/auth/bootstrap-status', (_req, res) => {
    const adminCount = db
      .prepare(`SELECT COUNT(*) as count FROM users WHERE role = 'system_admin'`)
      .get() as { count: number };
    const envPasscodeSet = Boolean(process.env.ADMIN_PASSCODE && process.env.ADMIN_PASSCODE.trim().length > 0);
    const activeStaffCount = getActiveApprovedStaffCount();
    res.json({
      needsSetup: adminCount.count === 0,
      hasEnvPasscode: envPasscodeSet,
      activeStaffCount,
      maxStaffAccounts: MAX_DIRECTOR_ACCOUNTS,
      staffLimitReached: activeStaffCount >= MAX_DIRECTOR_ACCOUNTS,
    });
  });

  // One-time atomic first-run System Admin setup
  app.post('/api/auth/bootstrap', (req, res) => {
    const adminCount = db
      .prepare(`SELECT COUNT(*) as count FROM users WHERE role = 'system_admin'`)
      .get() as { count: number };
    if (adminCount.count > 0) {
      res.status(409).json({ error: 'تم إعداد حساب مدير النظام مسبقاً.' });
      return;
    }

    const { fullName, email, password, passcode, seedDemoData, starterParentPassword } = req.body ?? {};
    const envPasscode = process.env.ADMIN_PASSCODE?.trim();
    if (envPasscode) {
      if (typeof passcode !== 'string' || passcode.trim() !== envPasscode) {
        res.status(403).json({ error: 'رمز التفعيل الإداري غير صحيح.' });
        return;
      }
    }

    if (typeof fullName !== 'string' || fullName.trim().length < 3) {
      res.status(400).json({ error: 'يرجى إدخال الاسم الكامل لمدير النظام.' });
      return;
    }
    if (typeof email !== 'string' || !isValidEmail(email)) {
      res.status(400).json({ error: 'يرجى إدخال بريد إلكتروني صحيح.' });
      return;
    }
    if (!isValidSchoolPassword(password)) {
      res.status(400).json({ error: PASSWORD_POLICY_MESSAGE });
      return;
    }
    if (seedDemoData && !isValidSchoolPassword(starterParentPassword)) {
      res.status(400).json({
        error: 'كلمة المرور المبدئية للحسابات النموذجية يجب أن تتكون من 4 أحرف ورقمين بأي ترتيب.',
      });
      return;
    }

    const cleanEmail = email.trim().toLowerCase();
    const passHash = hashPassword(password);

    const insertRes = db
      .prepare(
        `INSERT INTO users (email, password_hash, role, full_name, phone, is_active)
         VALUES (?, ?, 'system_admin', ?, ?, 1)`
      )
      .run(cleanEmail, passHash, fullName.trim(), '0500000001');
    const adminId = Number(insertRes.lastInsertRowid);

    logAudit({
      actorUserId: adminId,
      actorName: fullName.trim(),
      actorRole: 'system_admin',
      action: 'SYSTEM_BOOTSTRAP',
      targetType: 'user',
      targetId: adminId,
      details: 'تم تفعيل حساب الرئيس (صاحب جميع المسؤوليات) للمنصة.',
    });

    if (seedDemoData) {
      seedInitialSchoolRecords({
        adminUserId: adminId,
        adminName: fullName.trim(),
        starterPassword: String(starterParentPassword),
      });
    }

    const token = signSessionToken({ userId: adminId, role: 'system_admin', studentId: null });
    setSessionCookie(res, token);

    res.status(201).json({
      token,
      user: {
        id: adminId,
        email: cleanEmail,
        role: 'system_admin',
        fullName: fullName.trim(),
        phone: '0500000001',
      },
      student: null,
    });
  });

  // Unified secure login
  app.post('/api/auth/login', (req, res) => {
    const { loginMode, studentName, grade, section, email, password } = req.body ?? {};
    const mode = loginMode === 'staff' ? 'staff' : 'parent';

    // Parent / Student login: passwordless direct entry (auto-registers if not yet added by admin)
    if (mode === 'parent') {
      if (typeof studentName !== 'string' || !hasTriPartName(studentName)) {
        res.status(400).json({ error: 'يرجى إدخال اسم الطالب الثلاثي كاملاً.' });
        return;
      }

      const cleanStudentName = studentName.trim();
      const chosenGrade =
        typeof grade === 'string' && isValidGrade(grade.trim()) ? grade.trim() : 'الأول متوسط';
      const chosenSection =
        typeof section === 'string' && isValidSection(section.trim()) ? section.trim() : 'ألف';
      const normName = normalizeArabic(cleanStudentName);

      let candidates = db
        .prepare(
          `SELECT s.id as student_id, s.grade, s.section, u.id, u.email, u.role, u.full_name, u.phone,
                  u.is_active, u.locked_until
           FROM students s
           JOIN users u ON u.id = s.parent_user_id
           WHERE s.normalized_name = ? AND u.role = 'parent'`
        )
        .all(normName) as Array<{
        student_id: number;
        grade: string;
        section: string;
        id: number;
        email: string;
        role: 'parent';
        full_name: string;
        phone: string | null;
        is_active: number;
        locked_until: string | null;
      }>;

      if (candidates.length === 0) {
        const words = cleanStudentName.split(/\s+/).filter(Boolean);
        const derivedParentName = words.length > 1 ? `ولي أمر (${words.slice(1).join(' ')})` : `ولي أمر ${cleanStudentName}`;
        const placeholderEmail = `parent_${crypto.randomBytes(5).toString('hex')}@parent.alghad.local`;
        const placeholderPass = hashPassword(crypto.randomBytes(16).toString('hex'));

        const uRes = db
          .prepare(
            `INSERT INTO users (email, password_hash, role, approval_status, full_name, phone, is_active)
             VALUES (?, ?, 'parent', 'approved', ?, NULL, 1)`
          )
          .run(placeholderEmail, placeholderPass, derivedParentName);
        const newParentId = Number(uRes.lastInsertRowid);

        const sRes = db
          .prepare(
            `INSERT INTO students (full_name, normalized_name, grade, section, avatar_url, parent_user_id)
             VALUES (?, ?, ?, ?, NULL, ?)`
          )
          .run(cleanStudentName, normName, chosenGrade, chosenSection, newParentId);
        const newStudentId = Number(sRes.lastInsertRowid);

        logAudit({
          actorUserId: newParentId,
          actorName: derivedParentName,
          actorRole: 'parent',
          action: 'AUTO_REGISTER_PARENT_STUDENT',
          targetType: 'student',
          targetId: newStudentId,
          details: `دخول مباشر وتسجيل ذاتي للطالب (${cleanStudentName}) - ${chosenGrade} (${chosenSection}) دون إضافة مسبقة من الإدارة.`,
        });

        pushEventToStaff('attendance_updated', { studentId: newStudentId, selfRegistered: true });

        const studentData = getStudentRow(newStudentId) ?? null;
        const token = signSessionToken({
          userId: newParentId,
          role: 'parent',
          studentId: newStudentId,
        });
        setSessionCookie(res, token);

        res.json({
          token,
          user: {
            id: newParentId,
            email: placeholderEmail,
            role: 'parent',
            fullName: derivedParentName,
            phone: null,
          },
          student: studentData,
        });
        return;
      }

      if (candidates.length > 1) {
        if (typeof grade === 'string' && grade.trim() && typeof section === 'string' && section.trim()) {
          const filtered = candidates.filter(
            (c) => c.grade === grade.trim() && c.section === section.trim()
          );
          if (filtered.length > 0) {
            candidates = filtered;
          }
        }
        if (candidates.length > 1) {
          res.status(409).json({
            requiresDisambiguation: true,
            choices: candidates.map((c) => ({ grade: c.grade, section: c.section })),
            error: 'يوجد أكثر من طالب مسجل بهذا الاسم الثلاثي، يرجى تحديد الصف والشعبة للمتابعة.',
          });
          return;
        }
      }

      const matched = candidates[0];

      if (matched.is_active !== 1) {
        res.status(403).json({ error: 'تم إيقاف هذا الحساب مؤقتاً. يرجى مراجعة إدارة المدرسة.' });
        return;
      }

      if (matched.locked_until) {
        const lockTime = new Date(matched.locked_until + 'Z').getTime();
        if (Date.now() < lockTime) {
          const minsLeft = Math.max(1, Math.ceil((lockTime - Date.now()) / 60000));
          res.status(423).json({
            error: `الحساب مقفل مؤقتاً للمراجعة الأمنية. يرجى المحاولة بعد ${minsLeft} دقيقة أو مراجعة الإدارة.`,
          });
          return;
        }
      }

      db.prepare(
        `UPDATE users SET failed_attempts = 0, locked_until = NULL, updated_at = datetime('now') WHERE id = ?`
      ).run(matched.id);

      const studentData = getStudentRow(matched.student_id) ?? null;

      logAudit({
        actorUserId: matched.id,
        actorName: matched.full_name,
        actorRole: matched.role,
        action: 'LOGIN_SUCCESS',
        targetType: 'user',
        targetId: matched.id,
        details: `دخول مباشر لولي أمر الطالب (${cleanStudentName}) بدون كلمة مرور.`,
      });

      const token = signSessionToken({
        userId: matched.id,
        role: 'parent',
        studentId: matched.student_id,
      });
      setSessionCookie(res, token);

      res.json({
        token,
        user: {
          id: matched.id,
          email: matched.email,
          role: matched.role,
          fullName: matched.full_name,
          phone: matched.phone,
        },
        student: studentData,
      });
      return;
    }

    // Staff / Director / App Head login via Email + Password + App Head Approval
    if (typeof email !== 'string' || !isValidEmail(email)) {
      res.status(400).json({ error: 'يرجى إدخال البريد الإلكتروني بشكل صحيح.' });
      return;
    }
    if (typeof password !== 'string' || password.length === 0) {
      res.status(400).json({ error: 'يرجى إدخال كلمة المرور.' });
      return;
    }

    const cleanEmail = email.trim().toLowerCase();
    const user = db
      .prepare(
        `SELECT id, email, password_hash, role, approval_status, full_name, phone, is_active, failed_attempts, locked_until
         FROM users WHERE email = ?`
      )
      .get(cleanEmail) as
      | {
          id: number;
          email: string;
          password_hash: string;
          role: 'system_admin' | 'school_admin' | 'parent';
          approval_status: 'approved' | 'pending' | 'rejected';
          full_name: string;
          phone: string | null;
          is_active: number;
          failed_attempts: number;
          locked_until: string | null;
        }
      | undefined;

    if (!user) {
      res.status(401).json({ error: 'بيانات الدخول غير صحيحة.' });
      return;
    }

    if (user.is_active !== 1) {
      res.status(403).json({ error: 'تم إيقاف هذا الحساب مؤقتاً. يرجى مراجعة رئيس التطبيق.' });
      return;
    }

    if (user.locked_until) {
      const lockTime = new Date(user.locked_until + 'Z').getTime();
      if (Date.now() < lockTime) {
        const minsLeft = Math.max(1, Math.ceil((lockTime - Date.now()) / 60000));
        res.status(423).json({
          error: `تم قفل الحساب مؤقتاً لحمايته بعد عدة محاولات خاطئة. يرجى المحاولة بعد ${minsLeft} دقيقة أو مراجعة رئيس التطبيق.`,
        });
        return;
      }
    }

    if (user.role === 'parent') {
      res.status(403).json({ error: 'هذا الحساب خاص بولي الأمر والطالب، يرجى الدخول عبر تبويب دخول ولي الأمر والطالب.' });
      return;
    }

    const passwordOk = verifyPassword(password, user.password_hash);
    if (!passwordOk) {
      const nextAttempts = user.failed_attempts + 1;
      if (nextAttempts >= 5) {
        db.prepare(
          `UPDATE users SET failed_attempts = ?, locked_until = datetime('now', '+15 minutes'), updated_at = datetime('now') WHERE id = ?`
        ).run(nextAttempts, user.id);
        logAudit({
          actorUserId: user.id,
          actorName: user.full_name,
          actorRole: user.role,
          action: 'ACCOUNT_LOCKED',
          targetType: 'user',
          targetId: user.id,
          details: 'قفل مؤقت للحساب بعد 5 محاولات دخول فاشلة.',
        });
        res.status(423).json({
          error: 'تم تجاوز الحد المسموح من المحاولات الخاطئة. تم قفل الحساب لمدة 15 دقيقة لحمايته.',
        });
        return;
      }
      db.prepare(`UPDATE users SET failed_attempts = ?, updated_at = datetime('now') WHERE id = ?`).run(
        nextAttempts,
        user.id
      );
      res.status(401).json({
        error: `بيانات الدخول غير صحيحة. المحاولات المتبقية قبل الحماية المؤقتة: ${5 - nextAttempts}.`,
      });
      return;
    }

    // Enforce President (system_admin) approval for الإدارة / المدير
    if (user.role === 'school_admin') {
      if (user.approval_status === 'pending') {
        const sysAdminIds = getSystemAdminIds();
        const recentNotif = db
          .prepare(
            `SELECT id FROM notifications
             WHERE type = 'staff_approval_request' AND related_id = ?
               AND created_at >= datetime('now', '-60 seconds')
             LIMIT 1`
          )
          .get(user.id) as { id: number } | undefined;

        for (const adminId of sysAdminIds) {
          if (!recentNotif) {
            const nid = createNotification({
              recipientUserId: adminId,
              studentId: null,
              type: 'staff_approval_request',
              title: 'طلب موافقة فورية لتسجيل دخول الإدارة',
              body: `يحاول (${user.full_name} - ${user.email}) تسجيل الدخول الآن وينتظر موافقة الرئيس.`,
              targetSection: 'admin_staff',
              relatedId: user.id,
            });
            pushEventToUser(adminId, 'notification', {
              id: nid,
              type: 'staff_approval_request',
              title: 'محاولة دخول إدارية بانتظار موافقة الرئيس',
              body: `${user.full_name} بانتظار موافقتك للدخول الآن.`,
            });
          }
          pushEventToUser(adminId, 'staff_updated', { userId: user.id, approvalStatus: 'pending', loginAttempt: true });
        }

        res.status(403).json({
          awaitingApproval: true,
          error: 'حسابك الإداري مسجل بنجاح ولكنه بانتظار موافقة الرئيس (صاحب جميع المسؤوليات) للسماح بتسجيل الدخول الآن.',
        });
        return;
      }
      if (user.approval_status === 'rejected') {
        res.status(403).json({
          error: 'تم رفض أو إيقاف اعتماد هذا الحساب من قِبل الرئيس (صاحب جميع المسؤوليات). يرجى التواصل مع الرئيس.',
        });
        return;
      }
    }

    db.prepare(
      `UPDATE users SET failed_attempts = 0, locked_until = NULL, updated_at = datetime('now') WHERE id = ?`
    ).run(user.id);

    logAudit({
      actorUserId: user.id,
      actorName: user.full_name,
      actorRole: user.role,
      action: 'LOGIN_SUCCESS',
      targetType: 'user',
      targetId: user.id,
      details: `تسجيل دخول ناجح (${user.role}).`,
    });

    const token = signSessionToken({ userId: user.id, role: user.role, studentId: null });
    setSessionCookie(res, token);

    res.json({
      token,
      user: {
        id: user.id,
        email: user.email,
        role: user.role,
        approvalStatus: user.approval_status,
        fullName: user.full_name,
        phone: user.phone,
      },
      student: null,
    });
  });

  // Public staff / director registration request (first account ever becomes President; subsequent accounts require President approval)
  app.post('/api/auth/staff-request', (req, res) => {
    const existingPresidentCount = (
      db.prepare(`SELECT COUNT(*) as count FROM users WHERE role = 'system_admin'`).get() as { count: number }
    ).count;

    if (existingPresidentCount > 0 && getActiveApprovedStaffCount() >= MAX_DIRECTOR_ACCOUNTS) {
      res.status(409).json({
        error:
          'تم الوصول إلى الحد الأقصى المسموح به (حسابان اثنان فقط للمدير والإدارة). لا يمكن قبول طلبات جديدة حالياً إلا بعد حذف أو تعطيل الحساب الثاني من قِبل الرئيس.',
      });
      return;
    }

    const { fullName, email, phone, password } = req.body ?? {};
    if (typeof fullName !== 'string' || fullName.trim().length < 3) {
      res.status(400).json({ error: 'يرجى إدخال الاسم الكامل بشكل صحيح.' });
      return;
    }
    if (typeof email !== 'string' || !isValidEmail(email)) {
      res.status(400).json({ error: 'يرجى إدخال البريد الإلكتروني الرسمي بشكل صحيح.' });
      return;
    }
    if (!isValidSchoolPassword(password)) {
      res.status(400).json({ error: PASSWORD_POLICY_MESSAGE });
      return;
    }

    const cleanEmail = email.trim().toLowerCase();
    const existing = db.prepare(`SELECT id FROM users WHERE email = ?`).get(cleanEmail);
    if (existing) {
      res.status(409).json({ error: 'هذا البريد الإلكتروني مسجل مسبقاً في المنصة.' });
      return;
    }

    // If no President exists yet, the very first account automatically becomes the President with full control
    if (existingPresidentCount === 0) {
      const uRes = db
        .prepare(
          `INSERT INTO users (email, password_hash, role, approval_status, full_name, phone, is_active)
           VALUES (?, ?, 'system_admin', 'approved', ?, ?, 1)`
        )
        .run(cleanEmail, hashPassword(password), fullName.trim(), phone ? String(phone).trim() : null);
      const presidentId = Number(uRes.lastInsertRowid);

      logAudit({
        actorUserId: presidentId,
        actorName: fullName.trim(),
        actorRole: 'system_admin',
        action: 'SYSTEM_BOOTSTRAP',
        targetType: 'user',
        targetId: presidentId,
        details: 'تسجيل أول حساب في المنصة بصلاحية الرئيس (صاحب جميع المسؤوليات).',
      });

      const token = signSessionToken({ userId: presidentId, role: 'system_admin', studentId: null });
      setSessionCookie(res, token);

      res.status(201).json({
        promotedToPresident: true,
        token,
        user: {
          id: presidentId,
          email: cleanEmail,
          role: 'system_admin',
          approvalStatus: 'approved',
          fullName: fullName.trim(),
          phone: phone ? String(phone).trim() : null,
        },
        student: null,
        message: 'تم تفعيل حسابك بنجاح بصفتك الرئيس (صاحب جميع المسؤوليات).',
      });
      return;
    }

    const uRes = db
      .prepare(
        `INSERT INTO users (email, password_hash, role, approval_status, full_name, phone, is_active)
         VALUES (?, ?, 'school_admin', 'pending', ?, ?, 1)`
      )
      .run(cleanEmail, hashPassword(password), fullName.trim(), phone ? String(phone).trim() : null);
    const newStaffId = Number(uRes.lastInsertRowid);

    const sysAdminIds = getSystemAdminIds();
    for (const adminId of sysAdminIds) {
      const nid = createNotification({
        recipientUserId: adminId,
        studentId: null,
        type: 'staff_approval_request',
        title: 'طلب موافقة الرئيس لتسجيل دخول إدارة/مدير',
        body: `تقدّم ${fullName.trim()} (${cleanEmail}) بطلب اعتماد حساب إدارة/مدير وينتظر موافقة الرئيس.`,
        targetSection: 'admin_staff',
        relatedId: newStaffId,
      });
      pushEventToUser(adminId, 'notification', {
        id: nid,
        type: 'staff_approval_request',
        title: 'طلب اعتماد حساب إداري جديد',
        body: `${fullName.trim()} بانتظار موافقة الرئيس.`,
      });
      pushEventToUser(adminId, 'staff_updated', { userId: newStaffId, approvalStatus: 'pending' });
    }

    logAudit({
      actorUserId: newStaffId,
      actorName: fullName.trim(),
      actorRole: 'school_admin',
      action: 'STAFF_APPROVAL_REQUEST',
      targetType: 'user',
      targetId: newStaffId,
      details: `طلب إنشاء حساب إدارة/مدير جديد (${cleanEmail}) بانتظار موافقة الرئيس.`,
    });

    res.status(201).json({
      message:
        'تم استلام طلبك بنجاح! حساب الإدارة بانتظار موافقة الرئيس (صاحب جميع المسؤوليات) قبل السماح بتسجيل الدخول.',
    });
  });

  app.post('/api/auth/logout', (req, res) => {
    const authHeader = req.headers.authorization;
    const cookies = parseCookies(req.headers.cookie);
    const token =
      authHeader && authHeader.startsWith('Bearer ')
        ? authHeader.slice(7).trim()
        : cookies.alghad_session || '';

    if (token) {
      const payload = verifySessionToken(token);
      if (payload && payload.role === 'school_admin') {
        const u = db
          .prepare(`SELECT id, require_login_approval, approval_status FROM users WHERE id = ?`)
          .get(payload.userId) as
          | { id: number; require_login_approval: number; approval_status: string }
          | undefined;
        if (u && u.require_login_approval === 1 && u.approval_status === 'approved') {
          db.prepare(`UPDATE users SET approval_status = 'pending', updated_at = datetime('now') WHERE id = ?`).run(u.id);
          pushEventToStaff('staff_updated', { userId: u.id, approvalStatus: 'pending' });
        }
      }
    }

    clearSessionCookie(res);
    res.json({ ok: true });
  });

  app.get('/api/auth/me', requireAuth, (req, res) => {
    const authUser = req.authUser!;
    const student = authUser.studentId ? getStudentRow(authUser.studentId) ?? null : null;
    res.json({
      user: {
        id: authUser.id,
        email: authUser.email,
        role: authUser.role,
        fullName: authUser.fullName,
        phone: authUser.phone,
      },
      student,
    });
  });

  // Password recovery request (supports Student Tri-Part Name for parents OR Email for staff)
  app.post('/api/auth/forgot-password', (req, res) => {
    const { email, studentName } = req.body ?? {};
    const hasEmail = typeof email === 'string' && email.trim().length > 0;
    const hasStudent = typeof studentName === 'string' && studentName.trim().length > 0;

    if (!hasEmail && !hasStudent) {
      res.status(400).json({ error: 'يرجى إدخال اسم الطالب الثلاثي أو البريد الإلكتروني.' });
      return;
    }
    if (hasEmail && !isValidEmail(email)) {
      res.status(400).json({ error: 'يرجى إدخال بريد إلكتروني صحيح.' });
      return;
    }

    let user:
      | { id: number; email: string; role: 'system_admin' | 'school_admin' | 'parent'; full_name: string }
      | undefined;
    let linkedStudentName: string | null = null;
    let studentId: number | null = null;

    if (hasStudent && !hasEmail) {
      const row = db
        .prepare(
          `SELECT u.id, u.email, u.role, u.full_name, s.id as student_id, s.full_name as student_full_name
           FROM students s
           JOIN users u ON u.id = s.parent_user_id
           WHERE s.normalized_name = ? AND u.role = 'parent'
           LIMIT 1`
        )
        .get(normalizeArabic(studentName)) as
        | {
            id: number;
            email: string;
            role: 'parent';
            full_name: string;
            student_id: number;
            student_full_name: string;
          }
        | undefined;
      if (row) {
        user = { id: row.id, email: row.email, role: row.role, full_name: row.full_name };
        linkedStudentName = row.student_full_name;
        studentId = row.student_id;
      }
    } else if (hasEmail) {
      const cleanEmail = email.trim().toLowerCase();
      user = db
        .prepare(`SELECT id, email, role, full_name FROM users WHERE email = ?`)
        .get(cleanEmail) as
        | { id: number; email: string; role: 'system_admin' | 'school_admin' | 'parent'; full_name: string }
        | undefined;
      if (user && user.role === 'parent') {
        const student = db
          .prepare(`SELECT id, full_name, normalized_name FROM students WHERE parent_user_id = ?`)
          .get(user.id) as { id: number; full_name: string; normalized_name: string } | undefined;
        if (student) {
          if (hasStudent && normalizeArabic(studentName) !== student.normalized_name) {
            res.status(400).json({ error: 'اسم الطالب الثلاثي لا يطابق الحساب المسجل.' });
            return;
          }
          linkedStudentName = student.full_name;
          studentId = student.id;
        }
      }
    }

    if (user) {
      const code = String(crypto.randomInt(100000, 999999));
      const codeHash = hashCode(code);

      db.prepare(`UPDATE password_resets SET status = 'expired' WHERE user_id = ? AND status = 'pending'`).run(user.id);
      const resetRes = db
        .prepare(
          `INSERT INTO password_resets (user_id, email, student_name, code_hash, status, expires_at)
           VALUES (?, ?, ?, ?, 'pending', datetime('now', '+30 minutes'))`
        )
        .run(user.id, user.email, linkedStudentName, codeHash);

      const staffIds = getStaffUserIds();
      const accountLabel = linkedStudentName ? `ولي أمر الطالب: ${linkedStudentName}` : user.email;
      for (const staffId of staffIds) {
        const nid = createNotification({
          recipientUserId: staffId,
          studentId,
          type: 'password_reset_request',
          title: 'طلب استعادة كلمة المرور',
          body: `طلب (${accountLabel}) استعادة كلمة المرور. رمز التحقق الصادر لإرساله أو اعتماده: ${code}`,
          targetSection: 'admin_accounts',
          relatedId: Number(resetRes.lastInsertRowid),
        });
        pushEventToUser(staffId, 'notification', { id: nid, type: 'password_reset_request' });
      }

      logAudit({
        actorUserId: user.id,
        actorName: user.full_name,
        actorRole: user.role,
        action: 'PASSWORD_RESET_REQUESTED',
        targetType: 'user',
        targetId: user.id,
        details: `طلب استعادة كلمة المرور للحساب (${accountLabel}).`,
      });
    }

    res.json({
      message:
        'تم تسجيل طلب استعادة كلمة المرور وإرساله إلى إدارة المدرسة. عند استلام رمز التحقق من الإدارة يمكنك إكمال تعيين كلمة المرور الجديدة.',
    });
  });

  app.post('/api/auth/reset-password', (req, res) => {
    const { email, studentName, code, newPassword } = req.body ?? {};
    const hasEmail = typeof email === 'string' && email.trim().length > 0;
    const hasStudent = typeof studentName === 'string' && studentName.trim().length > 0;

    if (!hasEmail && !hasStudent) {
      res.status(400).json({ error: 'يرجى تحديد اسم الطالب الثلاثي أو البريد الإلكتروني.' });
      return;
    }
    if (hasEmail && !isValidEmail(email)) {
      res.status(400).json({ error: 'البريد الإلكتروني غير صحيح.' });
      return;
    }
    if (typeof code !== 'string' || code.trim().length !== 6) {
      res.status(400).json({ error: 'يرجى إدخال رمز التحقق المكون من 6 أرقام.' });
      return;
    }
    if (!isValidSchoolPassword(newPassword)) {
      res.status(400).json({ error: PASSWORD_POLICY_MESSAGE });
      return;
    }

    let user: { id: number; full_name: string; role: string } | undefined;
    if (hasStudent && !hasEmail) {
      user = db
        .prepare(
          `SELECT u.id, u.full_name, u.role
           FROM students s
           JOIN users u ON u.id = s.parent_user_id
           WHERE s.normalized_name = ? AND u.role = 'parent'
           LIMIT 1`
        )
        .get(normalizeArabic(studentName)) as { id: number; full_name: string; role: string } | undefined;
    } else if (hasEmail) {
      const cleanEmail = email.trim().toLowerCase();
      user = db.prepare(`SELECT id, full_name, role FROM users WHERE email = ?`).get(cleanEmail) as
        | { id: number; full_name: string; role: string }
        | undefined;
    }

    if (!user) {
      res.status(400).json({ error: 'تعذر التحقق من الطلب.' });
      return;
    }

    const resetRow = db
      .prepare(
        `SELECT id, code_hash, expires_at FROM password_resets
         WHERE user_id = ? AND status = 'pending'
         ORDER BY id DESC LIMIT 1`
      )
      .get(user.id) as { id: number; code_hash: string; expires_at: string } | undefined;

    if (!resetRow) {
      res.status(400).json({ error: 'لا يوجد طلب استعادة نشط لهذا الحساب.' });
      return;
    }

    const expTime = new Date(resetRow.expires_at + 'Z').getTime();
    if (Date.now() > expTime) {
      db.prepare(`UPDATE password_resets SET status = 'expired' WHERE id = ?`).run(resetRow.id);
      res.status(400).json({ error: 'انتهت صلاحية رمز التحقق. يرجى تقديم طلب جديد.' });
      return;
    }

    if (hashCode(code.trim()) !== resetRow.code_hash) {
      res.status(400).json({ error: 'رمز التحقق غير صحيح.' });
      return;
    }

    const newHash = hashPassword(newPassword);
    db.prepare(
      `UPDATE users SET password_hash = ?, failed_attempts = 0, locked_until = NULL, updated_at = datetime('now') WHERE id = ?`
    ).run(newHash, user.id);
    db.prepare(`UPDATE password_resets SET status = 'completed' WHERE id = ?`).run(resetRow.id);

    logAudit({
      actorUserId: user.id,
      actorName: user.full_name,
      actorRole: user.role,
      action: 'PASSWORD_RESET_COMPLETED',
      targetType: 'user',
      targetId: user.id,
      details: 'تم تحديث كلمة المرور عبر رمز الاستعادة.',
    });

    res.json({ message: 'تم تحديث كلمة المرور بنجاح. يمكنك الآن تسجيل الدخول.' });
  });

  // Real-time Server-Sent Events stream
  app.get('/api/notifications/stream', requireAuth, (req, res) => {
    const authUser = req.authUser!;
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const unregister = registerSseClient({
      userId: authUser.id,
      role: authUser.role,
      res,
    });

    res.write(`event: connected\ndata: ${JSON.stringify({ ok: true })}\n\n`);
    const keepAlive = setInterval(() => {
      try {
        res.write(`: ping\n\n`);
      } catch {
        clearInterval(keepAlive);
      }
    }, 25000);

    req.on('close', () => {
      clearInterval(keepAlive);
      unregister();
    });
  });

  // Secure attachment retrieval (RBAC + Student Ownership Check)
  app.get('/api/attachments/:id', requireAuth, (req, res) => {
    const authUser = req.authUser!;
    const attachmentId = Number(req.params.id);
    if (!Number.isInteger(attachmentId) || attachmentId <= 0) {
      res.status(400).json({ error: 'معرف المرفق غير صالح.' });
      return;
    }

    const att = db
      .prepare(
        `SELECT id, stored_filename, original_name, mime_type, student_id
         FROM attachments WHERE id = ?`
      )
      .get(attachmentId) as
      | { id: number; stored_filename: string; original_name: string; mime_type: string; student_id: number | null }
      | undefined;

    if (!att) {
      res.status(404).json({ error: 'المرفق غير موجود.' });
      return;
    }

    if (authUser.role === 'parent' && att.student_id !== authUser.studentId) {
      res.status(403).json({ error: 'غير مصرح بالاطلاع على مرفق طالب آخر.' });
      return;
    }

    const filePath = resolveSafeUploadPath(att.stored_filename);
    if (!filePath || !fs.existsSync(filePath)) {
      res.status(404).json({ error: 'ملف المرفق غير متوفر على الخادم.' });
      return;
    }

    res.setHeader('Content-Type', att.mime_type);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'");
    res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(att.original_name)}`);
    res.sendFile(filePath);
  });

  // ==================== PARENT PORTAL ROUTES ====================
  app.get('/api/parent/dashboard', requireAuth, requireRole('parent'), (req, res) => {
    const authUser = req.authUser!;
    if (!authUser.studentId) {
      res.status(404).json({ error: 'لم يتم ربط طالب بهذا الحساب.' });
      return;
    }

    const student = getStudentRow(authUser.studentId);
    const leaves = db
      .prepare(
        `SELECT l.id, l.student_id as studentId, s.full_name as studentName, l.parent_user_id as parentUserId,
                l.leave_type as leaveType, l.reason, l.start_date as startDate, l.end_date as endDate,
                l.attachment_id as attachmentId, a.original_name as attachmentName, a.mime_type as attachmentMime,
                l.status, l.admin_note as adminNote, l.rejection_reason as rejectionReason,
                u.full_name as reviewedByName, l.reviewed_at as reviewedAt, l.created_at as createdAt
         FROM leave_requests l
         JOIN students s ON s.id = l.student_id
         LEFT JOIN attachments a ON a.id = l.attachment_id
         LEFT JOIN users u ON u.id = l.reviewed_by
         WHERE l.student_id = ?
         ORDER BY l.id DESC LIMIT 20`
      )
      .all(authUser.studentId);

    const behaviors = db
      .prepare(
        `SELECT b.id, b.student_id as studentId, s.full_name as studentName,
                b.action_type as actionType, b.reason, b.suspension_days as suspensionDays,
                b.suspension_start as suspensionStart, b.suspension_end as suspensionEnd,
                b.admin_instructions as adminInstructions, b.recorded_date as recordedDate,
                b.staff_name as staffName, b.created_at as createdAt
         FROM behavior_records b
         JOIN students s ON s.id = b.student_id
         WHERE b.student_id = ?
         ORDER BY b.id DESC LIMIT 30`
      )
      .all(authUser.studentId);

    const notifications = db
      .prepare(
        `SELECT id, recipient_user_id as recipientUserId, student_id as studentId, type, title, body,
                target_section as targetSection, related_id as relatedId, is_read as isRead, created_at as createdAt
         FROM notifications
         WHERE recipient_user_id = ?
         ORDER BY id DESC LIMIT 50`
      )
      .all(authUser.id)
      .map((n: Record<string, unknown>) => ({ ...n, isRead: Boolean(n.isRead) }));

    const unreadCountRow = db
      .prepare(`SELECT COUNT(*) as count FROM notifications WHERE recipient_user_id = ? AND is_read = 0`)
      .get(authUser.id) as { count: number };

    const attendance = db
      .prepare(
        `SELECT a.id, a.student_id as studentId, s.full_name as studentName,
                a.attendance_date as attendanceDate, a.status, a.excuse_source as excuseSource,
                a.leave_request_id as leaveRequestId, a.notes, a.recorded_by_name as recordedByName,
                a.created_at as createdAt
         FROM attendance_records a
         JOIN students s ON s.id = a.student_id
         WHERE a.student_id = ?
         ORDER BY a.attendance_date DESC LIMIT 90`
      )
      .all(authUser.studentId) as Array<{ status: string }>;

    const presentDays = attendance.filter((r) => r.status === 'present').length;
    const absentUnexcusedDays = attendance.filter((r) => r.status === 'absent_unexcused').length;
    const absentExcusedDays = attendance.filter((r) => r.status === 'absent_excused').length;
    const lateDays = attendance.filter((r) => r.status === 'late').length;
    const totalDays = attendance.length;
    const attendanceRate =
      totalDays > 0
        ? Math.round(((presentDays + lateDays) / totalDays) * 100)
        : 100;

    res.json({
      student,
      leaves,
      behaviors,
      attendance,
      attendanceSummary: {
        totalDays,
        presentDays,
        absentUnexcusedDays,
        absentExcusedDays,
        lateDays,
        attendanceRate,
      },
      notifications,
      unreadCount: unreadCountRow.count,
    });
  });

  app.post('/api/parent/profile/photo', requireAuth, requireRole('parent'), (req, res) => {
    const authUser = req.authUser!;
    if (!authUser.studentId) {
      res.status(404).json({ error: 'لا يوجد طالب مرتبط بالحساب.' });
      return;
    }
    const { originalName, mimeType, base64Data } = req.body ?? {};
    if (typeof mimeType !== 'string' || !mimeType.startsWith('image/') || typeof base64Data !== 'string') {
      res.status(400).json({ error: 'يرجى اختيار صورة صالحة بصيغة JPG أو PNG.' });
      return;
    }

    try {
      const saved = saveValidatedAttachment(String(originalName || 'avatar.jpg'), mimeType, base64Data);
      const attRes = db
        .prepare(
          `INSERT INTO attachments (stored_filename, original_name, mime_type, size_bytes, uploaded_by_user_id, student_id)
           VALUES (?, ?, ?, ?, ?, ?)`
        )
        .run(saved.storedFilename, saved.cleanOriginalName, saved.mimeType, saved.sizeBytes, authUser.id, authUser.studentId);
      const attachmentId = Number(attRes.lastInsertRowid);
      const avatarUrl = `/api/attachments/${attachmentId}`;
      db.prepare(`UPDATE students SET avatar_url = ? WHERE id = ?`).run(avatarUrl, authUser.studentId);
      res.json({ avatarUrl });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'تعذر رفع الصورة.' });
    }
  });

  app.post('/api/parent/leaves', requireAuth, requireRole('parent'), (req, res) => {
    const authUser = req.authUser!;
    if (!authUser.studentId) {
      res.status(404).json({ error: 'لا يوجد طالب مرتبط بالحساب.' });
      return;
    }

    const { leaveType, reason, startDate, endDate, attachment } = req.body ?? {};
    const validTypes = ['sick', 'emergency', 'family', 'other'];
    if (!validTypes.includes(leaveType)) {
      res.status(400).json({ error: 'يرجى اختيار نوع الإجازة.' });
      return;
    }
    if (typeof reason !== 'string' || reason.trim().length < 5) {
      res.status(400).json({ error: 'يرجى كتابة سبب الإجازة بشكل واضح (5 أحرف على الأقل).' });
      return;
    }
    if (typeof startDate !== 'string' || typeof endDate !== 'string' || !startDate || !endDate) {
      res.status(400).json({ error: 'يرجى تحديد تاريخ بداية ونهاية الإجازة.' });
      return;
    }
    if (endDate < startDate) {
      res.status(400).json({ error: 'تاريخ نهاية الإجازة يجب أن يكون مساوياً لتاريخ البداية أو بعده.' });
      return;
    }

    let attachmentId: number | null = null;
    if (attachment && typeof attachment === 'object' && attachment.base64Data) {
      try {
        const saved = saveValidatedAttachment(
          String(attachment.originalName || 'medical-report'),
          String(attachment.mimeType || ''),
          String(attachment.base64Data)
        );
        const attRes = db
          .prepare(
            `INSERT INTO attachments (stored_filename, original_name, mime_type, size_bytes, uploaded_by_user_id, student_id)
             VALUES (?, ?, ?, ?, ?, ?)`
          )
          .run(saved.storedFilename, saved.cleanOriginalName, saved.mimeType, saved.sizeBytes, authUser.id, authUser.studentId);
        attachmentId = Number(attRes.lastInsertRowid);
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'تعذر حفظ المرفق.' });
        return;
      }
    }

    const student = db.prepare(`SELECT full_name FROM students WHERE id = ?`).get(authUser.studentId) as {
      full_name: string;
    };

    const insertRes = db
      .prepare(
        `INSERT INTO leave_requests (student_id, parent_user_id, leave_type, reason, start_date, end_date, attachment_id, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'pending')`
      )
      .run(authUser.studentId, authUser.id, leaveType, reason.trim(), startDate, endDate, attachmentId);
    const leaveId = Number(insertRes.lastInsertRowid);

    // Notify all active admins immediately
    const staffIds = getStaffUserIds();
    for (const staffId of staffIds) {
      const nid = createNotification({
        recipientUserId: staffId,
        studentId: authUser.studentId,
        type: 'leave_submitted',
        title: 'طلب إجازة جديد',
        body: `تم تقديم طلب إجازة جديد للطالب ${student.full_name} للفترة من ${startDate} إلى ${endDate}.`,
        targetSection: 'admin_leaves',
        relatedId: leaveId,
      });
      pushEventToUser(staffId, 'notification', {
        id: nid,
        type: 'leave_submitted',
        title: 'طلب إجازة جديد',
        body: `طلب إجازة جديد للطالب ${student.full_name}`,
      });
    }
    pushEventToStaff('leave_updated', { leaveId, studentId: authUser.studentId });

    logAudit({
      actorUserId: authUser.id,
      actorName: authUser.fullName,
      actorRole: authUser.role,
      action: 'LEAVE_SUBMITTED',
      targetType: 'leave_request',
      targetId: leaveId,
      details: `تقديم طلب إجازة للطالب ${student.full_name}.`,
    });

    res.status(201).json({ id: leaveId, message: 'تم إرسال طلب الإجازة بنجاح وإشعار إدارة المدرسة.' });
  });

  app.patch('/api/parent/notifications/:id/read', requireAuth, (req, res) => {
    const authUser = req.authUser!;
    const nid = Number(req.params.id);
    db.prepare(`UPDATE notifications SET is_read = 1 WHERE id = ? AND recipient_user_id = ?`).run(nid, authUser.id);
    res.json({ ok: true });
  });

  app.patch('/api/parent/notifications/read-all', requireAuth, (req, res) => {
    const authUser = req.authUser!;
    db.prepare(`UPDATE notifications SET is_read = 1 WHERE recipient_user_id = ?`).run(authUser.id);
    res.json({ ok: true });
  });

  // ==================== ADMIN & SYSTEM ADMIN ROUTES ====================
  app.get('/api/admin/overview', requireAuth, requireRole('system_admin', 'school_admin'), (req, res) => {
    const authUser = req.authUser!;
    const totalStudents = (db.prepare(`SELECT COUNT(*) as c FROM students`).get() as { c: number }).c;
    const totalAccounts = (db.prepare(`SELECT COUNT(*) as c FROM users`).get() as { c: number }).c;
    const pendingLeaves = (
      db.prepare(`SELECT COUNT(*) as c FROM leave_requests WHERE status = 'pending'`).get() as { c: number }
    ).c;
    const approvedLeaves = (
      db.prepare(`SELECT COUNT(*) as c FROM leave_requests WHERE status = 'approved'`).get() as { c: number }
    ).c;
    const reviewRequiredLeaves = (
      db.prepare(`SELECT COUNT(*) as c FROM leave_requests WHERE status = 'review_required'`).get() as { c: number }
    ).c;
    const totalSummons = (
      db.prepare(`SELECT COUNT(*) as c FROM behavior_records WHERE action_type = 'parent_summons'`).get() as { c: number }
    ).c;
    const totalMisconducts = (
      db.prepare(`SELECT COUNT(*) as c FROM behavior_records WHERE action_type = 'misconduct'`).get() as { c: number }
    ).c;
    const totalSuspensions = (
      db.prepare(`SELECT COUNT(*) as c FROM behavior_records WHERE action_type = 'suspension'`).get() as { c: number }
    ).c;

    const notifications = db
      .prepare(
        `SELECT id, recipient_user_id as recipientUserId, student_id as studentId, type, title, body,
                target_section as targetSection, related_id as relatedId, is_read as isRead, created_at as createdAt
         FROM notifications WHERE recipient_user_id = ? ORDER BY id DESC LIMIT 40`
      )
      .all(authUser.id)
      .map((n: Record<string, unknown>) => ({ ...n, isRead: Boolean(n.isRead) }));

    const unreadCount = (
      db.prepare(`SELECT COUNT(*) as c FROM notifications WHERE recipient_user_id = ? AND is_read = 0`).get(authUser.id) as {
        c: number;
      }
    ).c;

    const todayStr = new Date().toISOString().slice(0, 10);
    const todayAbsences = (
      db
        .prepare(
          `SELECT COUNT(*) as c FROM attendance_records
           WHERE attendance_date = ? AND status IN ('absent_unexcused', 'absent_excused')`
        )
        .get(todayStr) as { c: number }
    ).c;
    const totalUnexcusedAbsences = (
      db
        .prepare(`SELECT COUNT(*) as c FROM attendance_records WHERE status = 'absent_unexcused'`)
        .get() as { c: number }
    ).c;

    res.json({
      stats: {
        totalStudents,
        totalAccounts,
        pendingLeaves,
        approvedLeaves,
        reviewRequiredLeaves,
        totalSummons,
        totalMisconducts,
        totalSuspensions,
        todayAbsences,
        totalUnexcusedAbsences,
      },
      notifications,
      unreadCount,
    });
  });

  app.get('/api/admin/students', requireAuth, requireRole('system_admin', 'school_admin'), (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const norm = q ? normalizeArabic(q) : '';
    const rows = norm
      ? db
          .prepare(
            `SELECT s.id, s.full_name as fullName, s.grade, s.section, s.avatar_url as avatarUrl,
                    s.parent_user_id as parentUserId, s.created_at as createdAt,
                    u.full_name as parentName, u.email as parentEmail, u.phone as parentPhone,
                    u.is_active as isActive, u.locked_until as lockedUntil
             FROM students s
             JOIN users u ON u.id = s.parent_user_id
             WHERE s.normalized_name LIKE ? OR u.email LIKE ? OR u.full_name LIKE ?
             ORDER BY s.id DESC`
          )
          .all(`%${norm}%`, `%${q.toLowerCase()}%`, `%${q}%`)
      : db
          .prepare(
            `SELECT s.id, s.full_name as fullName, s.grade, s.section, s.avatar_url as avatarUrl,
                    s.parent_user_id as parentUserId, s.created_at as createdAt,
                    u.full_name as parentName, u.email as parentEmail, u.phone as parentPhone,
                    u.is_active as isActive, u.locked_until as lockedUntil
             FROM students s
             JOIN users u ON u.id = s.parent_user_id
             ORDER BY s.id DESC`
          )
          .all();

    res.json({
      students: rows.map((r: Record<string, unknown>) => ({
        ...r,
        isActive: Boolean(r.isActive),
      })),
    });
  });

  app.post('/api/admin/accounts', requireAuth, requireRole('system_admin', 'school_admin'), (req, res) => {
    const authUser = req.authUser!;
    const {
      accountType,
      email,
      password,
      parentName,
      phone,
      studentName,
      grade,
      section,
      staffRole,
    } = req.body ?? {};

    const isStaff = accountType === 'staff';
    const rawEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
    const rawPassword = typeof password === 'string' ? password : '';

    if (isStaff && !isValidEmail(rawEmail)) {
      res.status(400).json({ error: 'يرجى إدخال البريد الإلكتروني للموظف بشكل صحيح.' });
      return;
    }
    if (!isStaff && rawEmail && !isValidEmail(rawEmail)) {
      res.status(400).json({ error: 'صيغة البريد الإلكتروني غير صحيحة.' });
      return;
    }
    if (isStaff && !isValidSchoolPassword(rawPassword)) {
      res.status(400).json({ error: PASSWORD_POLICY_MESSAGE });
      return;
    }
    if (!isStaff && rawPassword && !isValidSchoolPassword(rawPassword)) {
      res.status(400).json({ error: PASSWORD_POLICY_MESSAGE });
      return;
    }

    const cleanEmail = rawEmail || `parent_${crypto.randomBytes(5).toString('hex')}@parent.alghad.local`;
    const exists = db.prepare(`SELECT id FROM users WHERE email = ?`).get(cleanEmail);
    if (exists) {
      res.status(409).json({ error: 'البريد الإلكتروني مسجل مسبقاً في النظام.' });
      return;
    }

    if (accountType === 'staff') {
      if (authUser.role !== 'system_admin') {
        res.status(403).json({ error: 'إنشاء حسابات الإدارة والمدراء متاح لرئيس التطبيق فقط.' });
        return;
      }
      if (getActiveApprovedStaffCount() >= MAX_DIRECTOR_ACCOUNTS) {
        res.status(409).json({
          error:
            'الحد الأقصى المسموح به هو حسابان اثنان فقط للمدير والإدارة. يمكنك تعطيل أو حذف الحساب الثاني أولاً لإضافة حساب جديد.',
        });
        return;
      }
      const role = staffRole === 'system_admin' ? 'system_admin' : 'school_admin';
      if (typeof parentName !== 'string' || parentName.trim().length < 3) {
        res.status(400).json({ error: 'يرجى إدخال اسم الموظف الكامل.' });
        return;
      }
      const uRes = db
        .prepare(
          `INSERT INTO users (email, password_hash, role, approval_status, full_name, phone, is_active)
           VALUES (?, ?, ?, 'approved', ?, ?, 1)`
        )
        .run(cleanEmail, hashPassword(rawPassword), role, parentName.trim(), phone ? String(phone).trim() : null);

      logAudit({
        actorUserId: authUser.id,
        actorName: authUser.fullName,
        actorRole: authUser.role,
        action: 'CREATE_STAFF_ACCOUNT',
        targetType: 'user',
        targetId: Number(uRes.lastInsertRowid),
        details: `إنشاء واعتماد حساب إداري (${role}) للموظف ${parentName.trim()} بواسطة رئيس التطبيق.`,
      });
      res.status(201).json({ id: Number(uRes.lastInsertRowid), message: 'تم إنشاء واعتماد الحساب الإداري بنجاح.' });
      return;
    }

    if (typeof parentName !== 'string' || parentName.trim().length < 3) {
      res.status(400).json({ error: 'يرجى إدخال اسم ولي الأمر.' });
      return;
    }
    if (typeof studentName !== 'string' || !hasTriPartName(studentName)) {
      res.status(400).json({ error: 'يرجى إدخال اسم الطالب الثلاثي كاملاً (ثلاث مقاطع على الأقل).' });
      return;
    }
    if (typeof grade !== 'string' || !isValidGrade(grade)) {
      res.status(400).json({ error: 'يرجى اختيار الصف الدراسي (الأول متوسط، الثاني متوسط، أو الثالث متوسط).' });
      return;
    }
    const cleanSection = String(section || 'ألف').trim();
    if (!isValidSection(cleanSection)) {
      res.status(400).json({ error: 'يرجى اختيار الشعبة (ألف، باء، أو جيم).' });
      return;
    }

    const effectiveParentPass = rawPassword || crypto.randomBytes(16).toString('hex');
    const uRes = db
      .prepare(
        `INSERT INTO users (email, password_hash, role, approval_status, full_name, phone, is_active)
         VALUES (?, ?, 'parent', 'approved', ?, ?, 1)`
      )
      .run(cleanEmail, hashPassword(effectiveParentPass), parentName.trim(), phone ? String(phone).trim() : null);
    const parentId = Number(uRes.lastInsertRowid);

    const sRes = db
      .prepare(
        `INSERT INTO students (full_name, normalized_name, grade, section, avatar_url, parent_user_id)
         VALUES (?, ?, ?, ?, NULL, ?)`
      )
      .run(studentName.trim(), normalizeArabic(studentName), grade.trim(), cleanSection, parentId);
    const studentId = Number(sRes.lastInsertRowid);

    logAudit({
      actorUserId: authUser.id,
      actorName: authUser.fullName,
      actorRole: authUser.role,
      action: 'CREATE_STUDENT_ACCOUNT',
      targetType: 'student',
      targetId: studentId,
      details: `إنشاء حساب طالب وولي أمر (دخول مباشر بالاسم الثلاثي): ${studentName.trim()}.`,
    });

    res.status(201).json({ studentId, parentId, message: 'تم إنشاء حساب الطالب وولي الأمر بنجاح.' });
  });

  app.patch('/api/admin/accounts/:userId', requireAuth, requireRole('system_admin', 'school_admin'), (req, res) => {
    const authUser = req.authUser!;
    const userId = Number(req.params.userId);
    const { fullName, email, phone, isActive, unlockAccount, studentName, grade, section } = req.body ?? {};

    const targetUser = db
      .prepare(`SELECT id, role, email, approval_status, is_active FROM users WHERE id = ?`)
      .get(userId) as
      | { id: number; role: string; email: string; approval_status: string; is_active: number }
      | undefined;
    if (!targetUser) {
      res.status(404).json({ error: 'الحساب غير موجود.' });
      return;
    }
    if (targetUser.role !== 'parent' && authUser.role !== 'system_admin') {
      res.status(403).json({ error: 'تعديل حسابات الإدارة متاح لمدير النظام فقط.' });
      return;
    }
    if (
      targetUser.role !== 'parent' &&
      isActive === true &&
      targetUser.is_active === 0 &&
      targetUser.approval_status === 'approved' &&
      getActiveApprovedStaffCount() >= MAX_DIRECTOR_ACCOUNTS
    ) {
      res.status(409).json({
        error: 'الحد الأقصى المسموح به هو حسابان اثنان فقط للمدير والإدارة. يرجى تعطيل أو حذف الحساب الآخر أولاً.',
      });
      return;
    }

    const trimmedEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
    if (targetUser.role !== 'parent' && trimmedEmail && !isValidEmail(trimmedEmail)) {
      res.status(400).json({ error: 'البريد الإلكتروني غير صالح.' });
      return;
    }
    if (targetUser.role === 'parent' && trimmedEmail && !isValidEmail(trimmedEmail)) {
      res.status(400).json({ error: 'البريد الإلكتروني غير صالح.' });
      return;
    }

    const nextEmail = trimmedEmail || targetUser.email;
    const conflict = db.prepare(`SELECT id FROM users WHERE email = ? AND id != ?`).get(nextEmail, userId);
    if (conflict) {
      res.status(409).json({ error: 'البريد الإلكتروني مستخدم في حساب آخر.' });
      return;
    }

    db.prepare(
      `UPDATE users
       SET full_name = COALESCE(?, full_name),
           email = ?,
           phone = COALESCE(?, phone),
           is_active = COALESCE(?, is_active),
           failed_attempts = CASE WHEN ? = 1 THEN 0 ELSE failed_attempts END,
           locked_until = CASE WHEN ? = 1 THEN NULL ELSE locked_until END,
           updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      fullName ? String(fullName).trim() : null,
      nextEmail,
      phone !== undefined ? String(phone).trim() : null,
      typeof isActive === 'boolean' ? (isActive ? 1 : 0) : null,
      unlockAccount ? 1 : 0,
      unlockAccount ? 1 : 0,
      userId
    );

    if (targetUser.role === 'parent' && (studentName || grade || section)) {
      if (studentName && !hasTriPartName(String(studentName))) {
        res.status(400).json({ error: 'اسم الطالب يجب أن يكون ثلاثياً.' });
        return;
      }
      if (grade && !isValidGrade(String(grade))) {
        res.status(400).json({ error: 'يرجى اختيار الصف الدراسي (الأول متوسط، الثاني متوسط، أو الثالث متوسط).' });
        return;
      }
      if (section && !isValidSection(String(section))) {
        res.status(400).json({ error: 'يرجى اختيار الشعبة (ألف، باء، أو جيم).' });
        return;
      }
      db.prepare(
        `UPDATE students
         SET full_name = COALESCE(?, full_name),
             normalized_name = COALESCE(?, normalized_name),
             grade = COALESCE(?, grade),
             section = COALESCE(?, section)
         WHERE parent_user_id = ?`
      ).run(
        studentName ? String(studentName).trim() : null,
        studentName ? normalizeArabic(String(studentName)) : null,
        grade ? String(grade).trim() : null,
        section ? String(section).trim() : null,
        userId
      );
    }

    logAudit({
      actorUserId: authUser.id,
      actorName: authUser.fullName,
      actorRole: authUser.role,
      action: 'UPDATE_ACCOUNT',
      targetType: 'user',
      targetId: userId,
      details: `تعديل بيانات الحساب (${nextEmail}).`,
    });

    res.json({ message: 'تم تحديث بيانات الحساب بنجاح.' });
  });

  app.post('/api/admin/accounts/:userId/reset-password', requireAuth, requireRole('system_admin', 'school_admin'), (req, res) => {
    const authUser = req.authUser!;
    const userId = Number(req.params.userId);
    const { newPassword } = req.body ?? {};
    if (!isValidSchoolPassword(newPassword)) {
      res.status(400).json({ error: PASSWORD_POLICY_MESSAGE });
      return;
    }

    const target = db.prepare(`SELECT id, role, email FROM users WHERE id = ?`).get(userId) as
      | { id: number; role: string; email: string }
      | undefined;
    if (!target) {
      res.status(404).json({ error: 'الحساب غير موجود.' });
      return;
    }
    if (target.role !== 'parent' && authUser.role !== 'system_admin') {
      res.status(403).json({ error: 'إعادة تعيين كلمات مرور الموظفين متاحة لمدير النظام فقط.' });
      return;
    }

    db.prepare(
      `UPDATE users SET password_hash = ?, failed_attempts = 0, locked_until = NULL, updated_at = datetime('now') WHERE id = ?`
    ).run(hashPassword(newPassword), userId);
    db.prepare(`UPDATE password_resets SET status = 'completed' WHERE user_id = ? AND status = 'pending'`).run(userId);

    logAudit({
      actorUserId: authUser.id,
      actorName: authUser.fullName,
      actorRole: authUser.role,
      action: 'ADMIN_RESET_PASSWORD',
      targetType: 'user',
      targetId: userId,
      details: `إعادة تعيين كلمة المرور للحساب ${target.email}.`,
    });

    res.json({ message: 'تم إعادة تعيين كلمة المرور وفك أي حظر مؤقت بنجاح.' });
  });

  app.get('/api/admin/staff', requireAuth, requireRole('system_admin'), (_req, res) => {
    const staff = db
      .prepare(
        `SELECT id, email, role, approval_status as approvalStatus, require_login_approval as requireLoginApproval,
                full_name as fullName, phone, is_active as isActive,
                failed_attempts as failedAttempts, locked_until as lockedUntil, created_at as createdAt
         FROM users
         WHERE role IN ('system_admin', 'school_admin')
         ORDER BY CASE WHEN approval_status = 'pending' THEN 0 WHEN approval_status = 'approved' THEN 1 ELSE 2 END, id ASC`
      )
      .all()
      .map((u: Record<string, unknown>) => ({
        ...u,
        isActive: Boolean(u.isActive),
        requireLoginApproval: Boolean(u.requireLoginApproval),
      }));
    res.json({
      staff,
      activeStaffCount: getActiveApprovedStaffCount(),
      maxStaffAccounts: MAX_DIRECTOR_ACCOUNTS,
    });
  });

  app.patch('/api/admin/staff/:userId/approval', requireAuth, requireRole('system_admin'), (req, res) => {
    const authUser = req.authUser!;
    const userId = Number(req.params.userId);
    const { approvalStatus } = req.body ?? {};
    if (approvalStatus !== 'approved' && approvalStatus !== 'rejected' && approvalStatus !== 'pending') {
      res.status(400).json({ error: 'حالة الاعتماد المطلوبة غير صالحة.' });
      return;
    }

    const target = db
      .prepare(
        `SELECT id, full_name, role, approval_status, is_active
         FROM users WHERE id = ? AND role IN ('system_admin', 'school_admin')`
      )
      .get(userId) as
      | { id: number; full_name: string; role: string; approval_status: string; is_active: number }
      | undefined;

    if (!target) {
      res.status(404).json({ error: 'الحساب الإداري غير موجود.' });
      return;
    }
    if (target.id === authUser.id || target.role === 'system_admin') {
      res.status(400).json({ error: 'لا يمكن تغيير حالة اعتماد حساب الرئيس.' });
      return;
    }
    if (
      approvalStatus === 'approved' &&
      target.approval_status !== 'approved' &&
      getActiveApprovedStaffCount() >= MAX_DIRECTOR_ACCOUNTS
    ) {
      res.status(409).json({
        error:
          'الحد الأقصى المسموح به هو حسابان اثنان فقط للمدير والإدارة. يرجى تعطيل أو حذف الحساب الثاني أولاً قبل اعتماد حساب جديد.',
      });
      return;
    }

    db.prepare(
      `UPDATE users SET approval_status = ?, updated_at = datetime('now') WHERE id = ?`
    ).run(approvalStatus, userId);

    logAudit({
      actorUserId: authUser.id,
      actorName: authUser.fullName,
      actorRole: authUser.role,
      action:
        approvalStatus === 'approved'
          ? 'APPROVE_STAFF_ACCOUNT'
          : approvalStatus === 'pending'
            ? 'REVOKE_STAFF_APPROVAL'
            : 'REJECT_STAFF_ACCOUNT',
      targetType: 'user',
      targetId: userId,
      details:
        approvalStatus === 'approved'
          ? `موافقة الرئيس على اعتماد الحساب الإداري (${target.full_name}).`
          : approvalStatus === 'pending'
            ? `سحب موافقة الدخول مؤقتاً للحساب الإداري (${target.full_name}).`
            : `رفض الرئيس لطلب اعتماد الحساب الإداري (${target.full_name}).`,
    });

    pushEventToStaff('staff_updated', { userId, approvalStatus });

    res.json({
      message:
        approvalStatus === 'approved'
          ? `تمت موافقة الرئيس واعتماد حساب (${target.full_name}) للدخول بنجاح.`
          : approvalStatus === 'pending'
            ? `تم سحب الموافقة وإيقاف دخول (${target.full_name}) حتى إعادة الاعتماد.`
            : `تم رفض طلب اعتماد حساب (${target.full_name}).`,
    });
  });

  app.patch('/api/admin/staff/:userId', requireAuth, requireRole('system_admin'), (req, res) => {
    const authUser = req.authUser!;
    const userId = Number(req.params.userId);
    const { role, isActive, requireLoginApproval, fullName, email, phone, unlockAccount } = req.body ?? {};
    const target = db
      .prepare(
        `SELECT id, full_name, email, role, approval_status, is_active
         FROM users WHERE id = ? AND role IN ('system_admin', 'school_admin')`
      )
      .get(userId) as
      | { id: number; full_name: string; email: string; role: string; approval_status: string; is_active: number }
      | undefined;

    if (!target) {
      res.status(404).json({ error: 'الحساب الإداري غير موجود.' });
      return;
    }
    if (userId === authUser.id && isActive === false) {
      res.status(400).json({ error: 'لا يمكنك تعطيل حساب الرئيس الحالي.' });
      return;
    }
    const nextRole = role === 'system_admin' ? 'system_admin' : role === 'school_admin' ? 'school_admin' : null;
    if (userId === authUser.id && nextRole === 'school_admin') {
      res.status(400).json({ error: 'لا يمكن تغيير دور حساب الرئيس الحالي.' });
      return;
    }
    if (
      isActive === true &&
      target.is_active === 0 &&
      target.approval_status === 'approved' &&
      getActiveApprovedStaffCount() >= MAX_DIRECTOR_ACCOUNTS
    ) {
      res.status(409).json({
        error:
          'الحد الأقصى المسموح به هو حسابان اثنان فقط للمدير والإدارة. يرجى تعطيل أو حذف الحساب الآخر قبل إعادة التفعيل.',
      });
      return;
    }

    let nextEmail: string | null = null;
    if (typeof email === 'string' && email.trim().length > 0) {
      if (!isValidEmail(email)) {
        res.status(400).json({ error: 'صيغة البريد الإلكتروني غير صحيحة.' });
        return;
      }
      nextEmail = email.trim().toLowerCase();
      if (nextEmail !== target.email) {
        const dup = db.prepare(`SELECT id FROM users WHERE email = ? AND id != ?`).get(nextEmail, userId);
        if (dup) {
          res.status(409).json({ error: 'هذا البريد الإلكتروني مستخدم لحساب آخر.' });
          return;
        }
      }
    }

    const nextName = typeof fullName === 'string' && fullName.trim().length >= 3 ? fullName.trim() : null;
    const nextPhone = typeof phone === 'string' ? phone.trim() || null : undefined;
    const nextRequireLoginApproval =
      typeof requireLoginApproval === 'boolean' ? (requireLoginApproval ? 1 : 0) : null;

    db.prepare(
      `UPDATE users
       SET role = COALESCE(?, role),
           is_active = COALESCE(?, is_active),
           require_login_approval = COALESCE(?, require_login_approval),
           full_name = COALESCE(?, full_name),
           email = COALESCE(?, email),
           phone = COALESCE(?, phone),
           failed_attempts = CASE WHEN ? = 1 THEN 0 ELSE failed_attempts END,
           locked_until = CASE WHEN ? = 1 THEN NULL ELSE locked_until END,
           updated_at = datetime('now')
       WHERE id = ? AND role IN ('system_admin', 'school_admin')`
    ).run(
      nextRole,
      typeof isActive === 'boolean' ? (isActive ? 1 : 0) : null,
      nextRequireLoginApproval,
      nextName,
      nextEmail,
      nextPhone !== undefined ? nextPhone : null,
      unlockAccount ? 1 : 0,
      unlockAccount ? 1 : 0,
      userId
    );

    logAudit({
      actorUserId: authUser.id,
      actorName: authUser.fullName,
      actorRole: authUser.role,
      action: 'UPDATE_STAFF_ROLE',
      targetType: 'user',
      targetId: userId,
      details: `تحديث بيانات وصلاحيات الحساب الإداري (${nextName || target.full_name}).`,
    });
    pushEventToStaff('staff_updated', { userId });
    res.json({ message: 'تم تحديث بيانات وصلاحيات الحساب الإداري بنجاح.' });
  });

  app.delete('/api/admin/staff/:userId', requireAuth, requireRole('system_admin'), (req, res) => {
    const authUser = req.authUser!;
    const userId = Number(req.params.userId);
    const target = db
      .prepare(`SELECT id, full_name, email, role FROM users WHERE id = ? AND role IN ('system_admin', 'school_admin')`)
      .get(userId) as { id: number; full_name: string; email: string; role: string } | undefined;

    if (!target) {
      res.status(404).json({ error: 'الحساب الإداري غير موجود.' });
      return;
    }
    if (target.id === authUser.id || target.role === 'system_admin') {
      res.status(400).json({ error: 'لا يمكن حذف حساب الرئيس الأساسي.' });
      return;
    }

    // Preserve historical school records created by this staff member under the President's ownership
    db.prepare(`UPDATE behavior_records SET recorded_by_user_id = ? WHERE recorded_by_user_id = ?`).run(authUser.id, userId);
    db.prepare(`UPDATE attendance_records SET recorded_by_user_id = ? WHERE recorded_by_user_id = ?`).run(authUser.id, userId);
    db.prepare(`UPDATE leave_requests SET reviewed_by = ? WHERE reviewed_by = ?`).run(authUser.id, userId);
    db.prepare(`UPDATE attachments SET uploaded_by_user_id = ? WHERE uploaded_by_user_id = ?`).run(authUser.id, userId);

    db.prepare(`DELETE FROM users WHERE id = ?`).run(userId);
    logAudit({
      actorUserId: authUser.id,
      actorName: authUser.fullName,
      actorRole: authUser.role,
      action: 'DELETE_STAFF_ACCOUNT',
      targetType: 'user',
      targetId: userId,
      details: `حذف الحساب الإداري (${target.full_name} - ${target.email}) بواسطة الرئيس.`,
    });
    pushEventToStaff('staff_updated', { userId, deleted: true });
    res.json({ message: `تم حذف الحساب الإداري (${target.full_name}) بنجاح وإتاحة المقعد الإداري.` });
  });

  // Full power deletions exclusive to President (system_admin)
  app.delete('/api/admin/accounts/:userId', requireAuth, requireRole('system_admin'), (req, res) => {
    const authUser = req.authUser!;
    const userId = Number(req.params.userId);
    const target = db
      .prepare(`SELECT id, full_name, role FROM users WHERE id = ?`)
      .get(userId) as { id: number; full_name: string; role: string } | undefined;
    if (!target) {
      res.status(404).json({ error: 'الحساب غير موجود.' });
      return;
    }
    if (target.role !== 'parent') {
      res.status(400).json({ error: 'يرجى حذف الحسابات الإدارية من قسم الموظفين والصلاحيات.' });
      return;
    }

    db.prepare(`DELETE FROM users WHERE id = ?`).run(userId);
    logAudit({
      actorUserId: authUser.id,
      actorName: authUser.fullName,
      actorRole: authUser.role,
      action: 'DELETE_PARENT_STUDENT_ACCOUNT',
      targetType: 'user',
      targetId: userId,
      details: `حذف حساب ولي الأمر والطالب المرتبط (${target.full_name}) بواسطة الرئيس.`,
    });
    pushEventToStaff('attendance_updated', { deletedUserId: userId });
    pushEventToStaff('leave_updated', { deletedUserId: userId });
    pushEventToStaff('behavior_updated', { deletedUserId: userId });
    res.json({ message: `تم حذف حساب (${target.full_name}) والطالب المرتبط به بنجاح.` });
  });

  app.delete('/api/admin/leaves/:id', requireAuth, requireRole('system_admin'), (req, res) => {
    const authUser = req.authUser!;
    const leaveId = Number(req.params.id);
    const leave = db.prepare(`SELECT id, student_id, parent_user_id FROM leave_requests WHERE id = ?`).get(leaveId) as
      | { id: number; student_id: number; parent_user_id: number }
      | undefined;
    if (!leave) {
      res.status(404).json({ error: 'طلب الإجازة غير موجود.' });
      return;
    }
    db.prepare(`DELETE FROM leave_requests WHERE id = ?`).run(leaveId);
    logAudit({
      actorUserId: authUser.id,
      actorName: authUser.fullName,
      actorRole: authUser.role,
      action: 'DELETE_LEAVE_REQUEST',
      targetType: 'leave_request',
      targetId: leaveId,
      details: `حذف طلب الإجازة رقم ${leaveId} بواسطة الرئيس.`,
    });
    pushEventToUser(leave.parent_user_id, 'leave_updated', { leaveId, deleted: true });
    pushEventToStaff('leave_updated', { leaveId, deleted: true });
    res.json({ message: 'تم حذف طلب الإجازة بنجاح.' });
  });

  app.delete('/api/admin/behaviors/:id', requireAuth, requireRole('system_admin'), (req, res) => {
    const authUser = req.authUser!;
    const behId = Number(req.params.id);
    const beh = db.prepare(`SELECT id, student_id FROM behavior_records WHERE id = ?`).get(behId) as
      | { id: number; student_id: number }
      | undefined;
    if (!beh) {
      res.status(404).json({ error: 'السجل السلوكي غير موجود.' });
      return;
    }
    const stu = db.prepare(`SELECT parent_user_id FROM students WHERE id = ?`).get(beh.student_id) as
      | { parent_user_id: number }
      | undefined;
    db.prepare(`DELETE FROM behavior_records WHERE id = ?`).run(behId);
    logAudit({
      actorUserId: authUser.id,
      actorName: authUser.fullName,
      actorRole: authUser.role,
      action: 'DELETE_BEHAVIOR_RECORD',
      targetType: 'behavior_record',
      targetId: behId,
      details: `حذف السجل السلوكي رقم ${behId} بواسطة الرئيس.`,
    });
    if (stu) pushEventToUser(stu.parent_user_id, 'behavior_updated', { behaviorId: behId, deleted: true });
    pushEventToStaff('behavior_updated', { behaviorId: behId, deleted: true });
    res.json({ message: 'تم حذف السجل السلوكي بنجاح.' });
  });

  app.delete('/api/admin/attendance/:id', requireAuth, requireRole('system_admin'), (req, res) => {
    const authUser = req.authUser!;
    const attId = Number(req.params.id);
    const att = db.prepare(`SELECT id, student_id FROM attendance_records WHERE id = ?`).get(attId) as
      | { id: number; student_id: number }
      | undefined;
    if (!att) {
      res.status(404).json({ error: 'سجل الحضور غير موجود.' });
      return;
    }
    const stu = db.prepare(`SELECT parent_user_id FROM students WHERE id = ?`).get(att.student_id) as
      | { parent_user_id: number }
      | undefined;
    db.prepare(`DELETE FROM attendance_records WHERE id = ?`).run(attId);
    logAudit({
      actorUserId: authUser.id,
      actorName: authUser.fullName,
      actorRole: authUser.role,
      action: 'DELETE_ATTENDANCE_RECORD',
      targetType: 'attendance',
      targetId: attId,
      details: `حذف سجل الحضور/الغياب رقم ${attId} بواسطة الرئيس.`,
    });
    if (stu) pushEventToUser(stu.parent_user_id, 'attendance_updated', { attendanceId: attId, deleted: true });
    pushEventToStaff('attendance_updated', { attendanceId: attId, deleted: true });
    res.json({ message: 'تم حذف سجل الحضور والغياب بنجاح.' });
  });

  app.delete('/api/admin/notifications/:id', requireAuth, requireRole('system_admin'), (req, res) => {
    const authUser = req.authUser!;
    const notifId = Number(req.params.id);
    const notif = db.prepare(`SELECT id FROM notifications WHERE id = ?`).get(notifId) as { id: number } | undefined;
    if (!notif) {
      res.status(404).json({ error: 'الإشعار غير موجود.' });
      return;
    }
    db.prepare(`DELETE FROM notifications WHERE id = ?`).run(notifId);
    logAudit({
      actorUserId: authUser.id,
      actorName: authUser.fullName,
      actorRole: authUser.role,
      action: 'DELETE_NOTIFICATION',
      targetType: 'notification',
      targetId: notifId,
      details: `حذف الإشعار رقم ${notifId} بواسطة الرئيس.`,
    });
    res.json({ message: 'تم حذف الإشعار بنجاح.' });
  });

  app.get('/api/admin/leaves', requireAuth, requireRole('system_admin', 'school_admin'), (req, res) => {
    const status = typeof req.query.status === 'string' ? req.query.status : 'all';
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const norm = q ? normalizeArabic(q) : '';

    let sql = `
      SELECT l.id, l.student_id as studentId, s.full_name as studentName, s.grade as studentGrade, s.section as studentSection,
             l.parent_user_id as parentUserId, p.full_name as parentName,
             l.leave_type as leaveType, l.reason, l.start_date as startDate, l.end_date as endDate,
             l.attachment_id as attachmentId, a.original_name as attachmentName, a.mime_type as attachmentMime,
             l.status, l.admin_note as adminNote, l.rejection_reason as rejectionReason,
             rv.full_name as reviewedByName, l.reviewed_at as reviewedAt, l.created_at as createdAt
      FROM leave_requests l
      JOIN students s ON s.id = l.student_id
      JOIN users p ON p.id = l.parent_user_id
      LEFT JOIN attachments a ON a.id = l.attachment_id
      LEFT JOIN users rv ON rv.id = l.reviewed_by
      WHERE 1=1
    `;
    const params: Array<string> = [];
    if (status && status !== 'all') {
      sql += ` AND l.status = ?`;
      params.push(status);
    }
    if (norm) {
      sql += ` AND s.normalized_name LIKE ?`;
      params.push(`%${norm}%`);
    }
    sql += ` ORDER BY l.id DESC`;

    const leaves = db.prepare(sql).all(...params);
    res.json({ leaves });
  });

  app.patch('/api/admin/leaves/:id/decision', requireAuth, requireRole('system_admin', 'school_admin'), (req, res) => {
    const authUser = req.authUser!;
    const leaveId = Number(req.params.id);
    const { decision, adminNote, rejectionReason } = req.body ?? {};
    if (!['approved', 'review_required', 'rejected'].includes(decision)) {
      res.status(400).json({ error: 'قرار المعالجة غير صالح.' });
      return;
    }
    if (decision === 'rejected' && (typeof rejectionReason !== 'string' || rejectionReason.trim().length < 3)) {
      res.status(400).json({ error: 'يجب توضيح سبب الرفض عند رفض طلب الإجازة.' });
      return;
    }

    const leave = db
      .prepare(
        `SELECT l.id, l.student_id, l.parent_user_id, l.start_date, l.end_date, s.full_name as studentName
         FROM leave_requests l JOIN students s ON s.id = l.student_id WHERE l.id = ?`
      )
      .get(leaveId) as
      | { id: number; student_id: number; parent_user_id: number; start_date: string; end_date: string; studentName: string }
      | undefined;

    if (!leave) {
      res.status(404).json({ error: 'طلب الإجازة غير موجود.' });
      return;
    }

    db.prepare(
      `UPDATE leave_requests
       SET status = ?, admin_note = ?, rejection_reason = ?, reviewed_by = ?, reviewed_at = datetime('now')
       WHERE id = ?`
    ).run(
      decision,
      adminNote ? String(adminNote).trim() : null,
      decision === 'rejected' ? String(rejectionReason).trim() : null,
      authUser.id,
      leaveId
    );

    let notifType = 'leave_approved';
    let notifTitle = 'تمت الموافقة على طلب الإجازة';
    let notifBody = `تمت الموافقة على طلب الإجازة للطالب ${leave.studentName} للفترة من ${leave.start_date} إلى ${leave.end_date}.`;

    if (decision === 'review_required') {
      notifType = 'leave_review';
      notifTitle = 'يرجى مراجعة إدارة المدرسة';
      notifBody = `بخصوص طلب إجازة الطالب ${leave.studentName}: يرجى مراجعة إدارة المدرسة.${adminNote ? ` ملاحظة الإدارة: ${String(adminNote).trim()}` : ''}`;
    } else if (decision === 'rejected') {
      notifType = 'leave_rejected';
      notifTitle = 'تم رفض طلب الإجازة';
      notifBody = `تم رفض طلب إجازة الطالب ${leave.studentName}. السبب: ${String(rejectionReason).trim()}`;
    }

    const nid = createNotification({
      recipientUserId: leave.parent_user_id,
      studentId: leave.student_id,
      type: notifType,
      title: notifTitle,
      body: notifBody,
      targetSection: 'leaves',
      relatedId: leaveId,
    });

    if (decision === 'approved') {
      const start = new Date(`${leave.start_date}T00:00:00Z`);
      const end = new Date(`${leave.end_date}T00:00:00Z`);
      if (!Number.isNaN(start.getTime()) && !Number.isNaN(end.getTime()) && end >= start) {
        const upsertAttendance = db.prepare(
          `INSERT INTO attendance_records
           (student_id, attendance_date, status, excuse_source, leave_request_id, notes, recorded_by_user_id, recorded_by_name)
           VALUES (?, ?, 'absent_excused', 'leave_request', ?, ?, ?, ?)
           ON CONFLICT(student_id, attendance_date) DO UPDATE SET
             status = 'absent_excused',
             excuse_source = 'leave_request',
             leave_request_id = excluded.leave_request_id,
             notes = excluded.notes,
             recorded_by_user_id = excluded.recorded_by_user_id,
             recorded_by_name = excluded.recorded_by_name,
             updated_at = datetime('now')`
        );
        const cur = new Date(start);
        for (let i = 0; i < 30 && cur <= end; i++) {
          const dayStr = cur.toISOString().slice(0, 10);
          upsertAttendance.run(
            leave.student_id,
            dayStr,
            leaveId,
            'غياب بعذر بناءً على طلب إجازة معتمد.',
            authUser.id,
            authUser.fullName
          );
          cur.setUTCDate(cur.getUTCDate() + 1);
        }
        pushEventToUser(leave.parent_user_id, 'attendance_updated', { studentId: leave.student_id });
        pushEventToStaff('attendance_updated', { studentId: leave.student_id });
      }
    }

    pushEventToUser(leave.parent_user_id, 'notification', {
      id: nid,
      type: notifType,
      title: notifTitle,
      body: notifBody,
    });
    pushEventToUser(leave.parent_user_id, 'leave_updated', { leaveId, status: decision });
    pushEventToStaff('leave_updated', { leaveId, status: decision });

    logAudit({
      actorUserId: authUser.id,
      actorName: authUser.fullName,
      actorRole: authUser.role,
      action: `LEAVE_${decision.toUpperCase()}`,
      targetType: 'leave_request',
      targetId: leaveId,
      details: `قرار (${decision}) لطلب إجازة الطالب ${leave.studentName}.`,
    });

    res.json({ message: 'تم حفظ القرار وإرسال إشعار فوري لولي الأمر.' });
  });

  app.get('/api/admin/behaviors', requireAuth, requireRole('system_admin', 'school_admin'), (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const norm = q ? normalizeArabic(q) : '';
    const sql = norm
      ? `SELECT b.id, b.student_id as studentId, s.full_name as studentName, s.grade as studentGrade, s.section as studentSection,
                b.action_type as actionType, b.reason, b.suspension_days as suspensionDays,
                b.suspension_start as suspensionStart, b.suspension_end as suspensionEnd,
                b.admin_instructions as adminInstructions, b.recorded_date as recordedDate,
                b.staff_name as staffName, b.created_at as createdAt
         FROM behavior_records b JOIN students s ON s.id = b.student_id
         WHERE s.normalized_name LIKE ?
         ORDER BY b.id DESC`
      : `SELECT b.id, b.student_id as studentId, s.full_name as studentName, s.grade as studentGrade, s.section as studentSection,
                b.action_type as actionType, b.reason, b.suspension_days as suspensionDays,
                b.suspension_start as suspensionStart, b.suspension_end as suspensionEnd,
                b.admin_instructions as adminInstructions, b.recorded_date as recordedDate,
                b.staff_name as staffName, b.created_at as createdAt
         FROM behavior_records b JOIN students s ON s.id = b.student_id
         ORDER BY b.id DESC`;

    const records = norm ? db.prepare(sql).all(`%${norm}%`) : db.prepare(sql).all();
    res.json({ records });
  });

  app.post('/api/admin/behaviors', requireAuth, requireRole('system_admin', 'school_admin'), (req, res) => {
    const authUser = req.authUser!;
    const {
      studentId,
      actionType,
      reason,
      suspensionDays,
      suspensionStart,
      suspensionEnd,
      adminInstructions,
      recordedDate,
      staffName,
    } = req.body ?? {};

    const sid = Number(studentId);
    const student = db
      .prepare(`SELECT id, full_name, parent_user_id FROM students WHERE id = ?`)
      .get(sid) as { id: number; full_name: string; parent_user_id: number } | undefined;

    if (!student) {
      res.status(404).json({ error: 'لم يتم العثور على الطالب المحدد.' });
      return;
    }
    if (!['parent_summons', 'suspension', 'misconduct'].includes(actionType)) {
      res.status(400).json({ error: 'نوع الإجراء السلوكي غير صالح.' });
      return;
    }
    if (typeof reason !== 'string' || reason.trim().length < 3) {
      res.status(400).json({ error: 'يرجى كتابة سبب الإجراء أو الملاحظة السلوكية.' });
      return;
    }

    let days: number | null = null;
    if (actionType === 'suspension') {
      days = Number(suspensionDays);
      if (!Number.isInteger(days) || days <= 0 || days > 90) {
        res.status(400).json({ error: 'يرجى تحديد مدة الفصل بالأيام (رقم صحيح موجب).' });
        return;
      }
      if (!suspensionStart || !suspensionEnd) {
        res.status(400).json({ error: 'يرجى تحديد تاريخ بداية ونهاية الفصل.' });
        return;
      }
    }

    const recDate = recordedDate ? String(recordedDate) : new Date().toISOString().slice(0, 10);
    const actorStaff = staffName && String(staffName).trim() ? String(staffName).trim() : authUser.fullName;

    const bRes = db
      .prepare(
        `INSERT INTO behavior_records
         (student_id, action_type, reason, suspension_days, suspension_start, suspension_end, admin_instructions, recorded_date, staff_name, recorded_by_user_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        student.id,
        actionType,
        reason.trim(),
        days,
        actionType === 'suspension' ? String(suspensionStart) : null,
        actionType === 'suspension' ? String(suspensionEnd) : null,
        adminInstructions ? String(adminInstructions).trim() : null,
        recDate,
        actorStaff,
        authUser.id
      );
    const behaviorId = Number(bRes.lastInsertRowid);

    let title = 'ملاحظة سلوكية مسجلة';
    let body = `تم تسجيل ملاحظة سلوكية على الطالب ${student.full_name}: ${reason.trim()}.`;
    if (actionType === 'parent_summons') {
      title = 'استدعاء ولي أمر';
      body = `استدعاء ولي أمر الطالب ${student.full_name} بتاريخ ${recDate}. السبب: ${reason.trim()}.${adminInstructions ? ` التعليمات: ${String(adminInstructions).trim()}` : ''}`;
    } else if (actionType === 'suspension') {
      title = 'قرار فصل الطالب';
      body = `قرار فصل للطالب ${student.full_name} لمدة ${days} يوم (من ${suspensionStart} إلى ${suspensionEnd}). السبب: ${reason.trim()}.`;
    }

    const nid = createNotification({
      recipientUserId: student.parent_user_id,
      studentId: student.id,
      type: actionType,
      title,
      body,
      targetSection: 'behavior',
      relatedId: behaviorId,
    });

    pushEventToUser(student.parent_user_id, 'notification', {
      id: nid,
      type: actionType,
      title,
      body,
    });
    pushEventToUser(student.parent_user_id, 'behavior_updated', { behaviorId });
    pushEventToStaff('behavior_updated', { behaviorId });

    logAudit({
      actorUserId: authUser.id,
      actorName: authUser.fullName,
      actorRole: authUser.role,
      action: `BEHAVIOR_${actionType.toUpperCase()}`,
      targetType: 'behavior_record',
      targetId: behaviorId,
      details: `تسجيل (${actionType}) للطالب ${student.full_name}.`,
    });

    res.status(201).json({ id: behaviorId, message: 'تم توثيق الإجراء وإرسال إشعار فوري إلى ولي الأمر.' });
  });

  // Attendance & Absences Management
  app.get('/api/admin/attendance', requireAuth, requireRole('system_admin', 'school_admin'), (req, res) => {
    const dateParam = typeof req.query.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date)
      ? req.query.date
      : new Date().toISOString().slice(0, 10);
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const norm = q ? normalizeArabic(q) : '';
    const statusFilter = typeof req.query.status === 'string' ? req.query.status : 'all';

    const studentRows = norm
      ? db
          .prepare(
            `SELECT s.id, s.full_name as fullName, s.grade, s.section,
                    a.id as todayAttendanceId, a.status as todayStatus, a.notes as todayNotes, a.excuse_source as excuseSource,
                    (SELECT COUNT(*) FROM attendance_records ar WHERE ar.student_id = s.id AND ar.status = 'absent_unexcused') as totalUnexcused,
                    (SELECT COUNT(*) FROM attendance_records ar WHERE ar.student_id = s.id AND ar.status = 'absent_excused') as totalExcused,
                    (SELECT COUNT(*) FROM attendance_records ar WHERE ar.student_id = s.id AND ar.status = 'late') as totalLate
             FROM students s
             LEFT JOIN attendance_records a ON a.student_id = s.id AND a.attendance_date = ?
             WHERE s.normalized_name LIKE ?
             ORDER BY s.full_name ASC`
          )
          .all(dateParam, `%${norm}%`)
      : db
          .prepare(
            `SELECT s.id, s.full_name as fullName, s.grade, s.section,
                    a.id as todayAttendanceId, a.status as todayStatus, a.notes as todayNotes, a.excuse_source as excuseSource,
                    (SELECT COUNT(*) FROM attendance_records ar WHERE ar.student_id = s.id AND ar.status = 'absent_unexcused') as totalUnexcused,
                    (SELECT COUNT(*) FROM attendance_records ar WHERE ar.student_id = s.id AND ar.status = 'absent_excused') as totalExcused,
                    (SELECT COUNT(*) FROM attendance_records ar WHERE ar.student_id = s.id AND ar.status = 'late') as totalLate
             FROM students s
             LEFT JOIN attendance_records a ON a.student_id = s.id AND a.attendance_date = ?
             ORDER BY s.full_name ASC`
          )
          .all(dateParam);

    let logSql = `
      SELECT a.id, a.student_id as studentId, s.full_name as studentName, s.grade as studentGrade, s.section as studentSection,
             a.attendance_date as attendanceDate, a.status, a.excuse_source as excuseSource,
             a.leave_request_id as leaveRequestId, a.notes, a.recorded_by_name as recordedByName, a.created_at as createdAt
      FROM attendance_records a
      JOIN students s ON s.id = a.student_id
      WHERE 1=1
    `;
    const logParams: Array<string> = [];
    if (statusFilter && statusFilter !== 'all') {
      logSql += ` AND a.status = ?`;
      logParams.push(statusFilter);
    }
    if (norm) {
      logSql += ` AND s.normalized_name LIKE ?`;
      logParams.push(`%${norm}%`);
    }
    logSql += ` ORDER BY a.attendance_date DESC, a.id DESC LIMIT 120`;

    const records = db.prepare(logSql).all(...logParams);
    res.json({ date: dateParam, rollCall: studentRows, records });
  });

  app.post('/api/admin/attendance', requireAuth, requireRole('system_admin', 'school_admin'), (req, res) => {
    const authUser = req.authUser!;
    const { attendanceDate, entries } = req.body ?? {};
    if (typeof attendanceDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(attendanceDate)) {
      res.status(400).json({ error: 'يرجى تحديد تاريخ التحضير بصيغة صحيحة.' });
      return;
    }
    if (!Array.isArray(entries) || entries.length === 0) {
      res.status(400).json({ error: 'لا توجد سجلات تحضير لحفظها.' });
      return;
    }

    const validStatuses = ['present', 'absent_unexcused', 'absent_excused', 'late'];
    const upsert = db.prepare(
      `INSERT INTO attendance_records
       (student_id, attendance_date, status, excuse_source, notes, recorded_by_user_id, recorded_by_name)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(student_id, attendance_date) DO UPDATE SET
         status = excluded.status,
         excuse_source = excluded.excuse_source,
         notes = excluded.notes,
         recorded_by_user_id = excluded.recorded_by_user_id,
         recorded_by_name = excluded.recorded_by_name,
         updated_at = datetime('now')`
    );

    let savedCount = 0;
    let notifiedCount = 0;

    for (const item of entries) {
      const sid = Number(item?.studentId);
      const status = String(item?.status || '');
      const notes = item?.notes ? String(item.notes).trim() : null;
      if (!Number.isInteger(sid) || !validStatuses.includes(status)) continue;

      const student = db
        .prepare(`SELECT id, full_name, parent_user_id FROM students WHERE id = ?`)
        .get(sid) as { id: number; full_name: string; parent_user_id: number } | undefined;
      if (!student) continue;

      const existing = db
        .prepare(`SELECT status FROM attendance_records WHERE student_id = ? AND attendance_date = ?`)
        .get(sid, attendanceDate) as { status: string } | undefined;

      upsert.run(
        sid,
        attendanceDate,
        status,
        status === 'absent_excused' ? 'admin' : null,
        notes,
        authUser.id,
        authUser.fullName
      );
      savedCount++;

      // Send immediate alert if newly marked absent_unexcused or late
      const statusChanged = !existing || existing.status !== status;
      if (statusChanged && (status === 'absent_unexcused' || status === 'late')) {
        const isAbsence = status === 'absent_unexcused';
        const notifType = isAbsence ? 'absence_alert' : 'late_alert';
        const title = isAbsence ? 'إشعار غياب طالب بدون عذر' : 'إشعار تأخر صباحي';
        const body = isAbsence
          ? `تم تسجيل غياب بدون عذر للطالب ${student.full_name} بتاريخ ${attendanceDate}.${notes ? ` ملاحظة: ${notes}` : ' يمكنكم تقديم طلب إجازة لتوضيح السبب.'}`
          : `تم تسجيل تأخر صباحي للطالب ${student.full_name} بتاريخ ${attendanceDate}.${notes ? ` ملاحظة: ${notes}` : ''}`;

        const nid = createNotification({
          recipientUserId: student.parent_user_id,
          studentId: student.id,
          type: notifType,
          title,
          body,
          targetSection: 'attendance',
        });

        pushEventToUser(student.parent_user_id, 'notification', {
          id: nid,
          type: notifType,
          title,
          body,
        });
        notifiedCount++;
      }
      pushEventToUser(student.parent_user_id, 'attendance_updated', { studentId: student.id, attendanceDate });
    }

    pushEventToStaff('attendance_updated', { attendanceDate });

    logAudit({
      actorUserId: authUser.id,
      actorName: authUser.fullName,
      actorRole: authUser.role,
      action: 'ATTENDANCE_RECORDED',
      targetType: 'attendance',
      targetId: attendanceDate,
      details: `حفظ سجل الحضور والغياب بتاريخ ${attendanceDate} لـ ${savedCount} طالب (إرسال ${notifiedCount} إشعار لولي أمر).`,
    });

    res.status(201).json({
      savedCount,
      notifiedCount,
      message: `تم حفظ سجل التحضير لـ ${savedCount} طالب${notifiedCount > 0 ? ` وإرسال ${notifiedCount} إشعار فوري لأولياء الأمور` : ''}.`,
    });
  });

  app.post('/api/admin/attendance/clear', requireAuth, requireRole('system_admin', 'school_admin'), (req, res) => {
    const authUser = req.authUser!;
    const { studentId, attendanceDate } = req.body ?? {};
    const sid = Number(studentId);
    if (!Number.isInteger(sid) || typeof attendanceDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(attendanceDate)) {
      res.status(400).json({ error: 'بيانات غير صالحة لإرجاع الطالب إلى قائمة التحضير.' });
      return;
    }

    const student = db
      .prepare(`SELECT id, full_name, parent_user_id FROM students WHERE id = ?`)
      .get(sid) as { id: number; full_name: string; parent_user_id: number } | undefined;
    if (!student) {
      res.status(404).json({ error: 'الطالب غير موجود.' });
      return;
    }

    db.prepare(`DELETE FROM attendance_records WHERE student_id = ? AND attendance_date = ?`).run(sid, attendanceDate);
    logAudit({
      actorUserId: authUser.id,
      actorName: authUser.fullName,
      actorRole: authUser.role,
      action: 'ATTENDANCE_CLEARED_TO_PENDING',
      targetType: 'attendance',
      targetId: `${sid}:${attendanceDate}`,
      details: `إرجاع الطالب (${student.full_name}) إلى قائمة انتظار التحضير ليوم ${attendanceDate}.`,
    });

    pushEventToUser(student.parent_user_id, 'attendance_updated', { studentId: sid, attendanceDate });
    pushEventToStaff('attendance_updated', { studentId: sid, attendanceDate });
    res.json({ message: `تم إرجاع (${student.full_name}) إلى قائمة التحضير بنجاح.` });
  });

  app.post('/api/admin/notifications/send', requireAuth, requireRole('system_admin', 'school_admin'), (req, res) => {
    const authUser = req.authUser!;
    const { scope, studentId, title, body } = req.body ?? {};
    if (typeof title !== 'string' || title.trim().length < 2) {
      res.status(400).json({ error: 'يرجى إدخال عنوان الإشعار أو الإعلان.' });
      return;
    }
    if (typeof body !== 'string' || body.trim().length < 5) {
      res.status(400).json({ error: 'يرجى كتابة نص الرسالة بشكل واضح.' });
      return;
    }

    if (scope === 'broadcast') {
      const parents = db
        .prepare(
          `SELECT u.id as parentUserId, s.id as studentId
           FROM users u
           LEFT JOIN students s ON s.parent_user_id = u.id
           WHERE u.role = 'parent' AND u.is_active = 1`
        )
        .all() as Array<{ parentUserId: number; studentId: number | null }>;

      for (const p of parents) {
        createNotification({
          recipientUserId: p.parentUserId,
          studentId: p.studentId,
          type: 'announcement',
          title: title.trim(),
          body: body.trim(),
          targetSection: 'notifications',
        });
      }

      pushEventToParents('notification', {
        type: 'announcement',
        title: title.trim(),
        body: body.trim(),
      });

      logAudit({
        actorUserId: authUser.id,
        actorName: authUser.fullName,
        actorRole: authUser.role,
        action: 'BROADCAST_ANNOUNCEMENT',
        targetType: 'notification',
        details: `إرسال إعلان مدرسي عام إلى ${parents.length} ولي أمر: ${title.trim()}.`,
      });

      res.status(201).json({ message: `تم إرسال الإعلان العام إلى ${parents.length} ولي أمر.` });
      return;
    }

    const sid = Number(studentId);
    const student = db
      .prepare(`SELECT id, full_name, parent_user_id FROM students WHERE id = ?`)
      .get(sid) as { id: number; full_name: string; parent_user_id: number } | undefined;
    if (!student) {
      res.status(404).json({ error: 'يرجى اختيار الطالب المستهدف.' });
      return;
    }

    const nid = createNotification({
      recipientUserId: student.parent_user_id,
      studentId: student.id,
      type: 'general_alert',
      title: title.trim(),
      body: body.trim(),
      targetSection: 'notifications',
    });

    pushEventToUser(student.parent_user_id, 'notification', {
      id: nid,
      type: 'general_alert',
      title: title.trim(),
      body: body.trim(),
    });

    logAudit({
      actorUserId: authUser.id,
      actorName: authUser.fullName,
      actorRole: authUser.role,
      action: 'SEND_INDIVIDUAL_NOTIFICATION',
      targetType: 'notification',
      targetId: nid,
      details: `إرسال إشعار فردي لولي أمر الطالب ${student.full_name}: ${title.trim()}.`,
    });

    res.status(201).json({ message: 'تم إرسال الإشعار الفردي بنجاح.' });
  });

  app.get('/api/admin/password-resets', requireAuth, requireRole('system_admin', 'school_admin'), (_req, res) => {
    const resets = db
      .prepare(
        `SELECT pr.id, pr.user_id as userId, pr.email, u.full_name as fullName,
                pr.student_name as studentName, pr.status, pr.expires_at as expiresAt, pr.created_at as createdAt
         FROM password_resets pr
         JOIN users u ON u.id = pr.user_id
         ORDER BY pr.id DESC LIMIT 30`
      )
      .all();
    res.json({ resets });
  });

  app.get('/api/admin/archive', requireAuth, requireRole('system_admin', 'school_admin'), (_req, res) => {
    const auditLogs = db
      .prepare(
        `SELECT id, actor_user_id as actorUserId, actor_name as actorName, actor_role as actorRole,
                action, target_type as targetType, target_id as targetId, details, created_at as createdAt
         FROM audit_logs ORDER BY id DESC LIMIT 100`
      )
      .all();
    res.json({ auditLogs });
  });

  app.get('/api/admin/export/csv', requireAuth, requireRole('system_admin', 'school_admin'), (req, res) => {
    const dataset = String(req.query.type || 'leaves');
    let csv = '';

    if (dataset === 'attendance') {
      const rows = db
        .prepare(
          `SELECT a.id, s.full_name as studentName, s.grade, a.attendance_date, a.status, a.notes, a.recorded_by_name
           FROM attendance_records a JOIN students s ON s.id = a.student_id
           ORDER BY a.attendance_date DESC, a.id DESC`
        )
        .all() as Array<Record<string, unknown>>;
      const header = ['رقم السجل', 'اسم الطالب الثلاثي', 'الصف', 'التاريخ', 'الحالة', 'ملاحظات', 'المسؤول'];
      csv = [
        header.map(escapeCsvCell).join(','),
        ...rows.map((r) =>
          [r.id, r.studentName, r.grade, r.attendance_date, r.status, r.notes ?? '-', r.recorded_by_name]
            .map(escapeCsvCell)
            .join(',')
        ),
      ].join('\n');
    } else if (dataset === 'behaviors') {
      const rows = db
        .prepare(
          `SELECT b.id, s.full_name as studentName, s.grade, b.action_type, b.reason, b.suspension_days, b.recorded_date, b.staff_name
           FROM behavior_records b JOIN students s ON s.id = b.student_id ORDER BY b.id DESC`
        )
        .all() as Array<Record<string, unknown>>;
      const header = ['رقم السجل', 'اسم الطالب الثلاثي', 'الصف', 'الإجراء', 'السبب', 'مدة الفصل', 'التاريخ', 'المسؤول'];
      csv = [
        header.map(escapeCsvCell).join(','),
        ...rows.map((r) =>
          [r.id, r.studentName, r.grade, r.action_type, r.reason, r.suspension_days ?? '-', r.recorded_date, r.staff_name]
            .map(escapeCsvCell)
            .join(',')
        ),
      ].join('\n');
    } else if (dataset === 'students') {
      const rows = db
        .prepare(
          `SELECT s.id, s.full_name as studentName, s.grade, s.section, u.full_name as parentName, u.email, u.phone
           FROM students s JOIN users u ON u.id = s.parent_user_id ORDER BY s.id DESC`
        )
        .all() as Array<Record<string, unknown>>;
      const header = ['رقم الطالب', 'اسم الطالب الثلاثي', 'الصف', 'الشعبة', 'ولي الأمر', 'البريد الإلكتروني', 'الهاتف'];
      csv = [
        header.map(escapeCsvCell).join(','),
        ...rows.map((r) =>
          [r.id, r.studentName, r.grade, r.section, r.parentName, r.email, r.phone ?? '-'].map(escapeCsvCell).join(',')
        ),
      ].join('\n');
    } else {
      const rows = db
        .prepare(
          `SELECT l.id, s.full_name as studentName, l.leave_type, l.start_date, l.end_date, l.status, l.reason, l.created_at
           FROM leave_requests l JOIN students s ON s.id = l.student_id ORDER BY l.id DESC`
        )
        .all() as Array<Record<string, unknown>>;
      const header = ['رقم الطلب', 'اسم الطالب الثلاثي', 'نوع الإجازة', 'من تاريخ', 'إلى تاريخ', 'الحالة', 'السبب', 'تاريخ الإرسال'];
      csv = [
        header.map(escapeCsvCell).join(','),
        ...rows.map((r) =>
          [r.id, r.studentName, r.leave_type, r.start_date, r.end_date, r.status, r.reason, r.created_at]
            .map(escapeCsvCell)
            .join(',')
        ),
      ].join('\n');
    }

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="alghad-${dataset}-${Date.now()}.csv"`);
    res.send('\uFEFF' + csv);
  });

  app.get('/api/admin/backup', requireAuth, requireRole('system_admin'), (req, res) => {
    const authUser = req.authUser!;
    const backup = {
      exportedAt: new Date().toISOString(),
      platform: 'Al-Ghad Al-Amthal',
      students: db.prepare(`SELECT id, full_name, grade, section, parent_user_id, created_at FROM students`).all(),
      users: db
        .prepare(`SELECT id, email, role, full_name, phone, is_active, created_at FROM users`)
        .all(),
      leaveRequests: db.prepare(`SELECT * FROM leave_requests`).all(),
      behaviorRecords: db.prepare(`SELECT * FROM behavior_records`).all(),
      attendanceRecords: db.prepare(`SELECT * FROM attendance_records`).all(),
      auditLogs: db.prepare(`SELECT * FROM audit_logs ORDER BY id DESC LIMIT 500`).all(),
    };

    logAudit({
      actorUserId: authUser.id,
      actorName: authUser.fullName,
      actorRole: authUser.role,
      action: 'SYSTEM_BACKUP_EXPORT',
      targetType: 'system',
      details: 'تصدير نسخة احتياطية كاملة لقاعدة بيانات المنصة.',
    });

    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="alghad-backup-${Date.now()}.json"`);
    res.send(JSON.stringify(backup, null, 2));
  });

  // Vite dev middleware or production static assets
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const port = Number(process.env.PORT || 3000);
  app.listen(port, '0.0.0.0', () => {
    console.log(`Al-Ghad Al-Amthal server listening on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
