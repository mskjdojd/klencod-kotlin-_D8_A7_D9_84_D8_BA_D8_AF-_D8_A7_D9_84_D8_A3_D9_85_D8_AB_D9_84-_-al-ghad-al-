import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { hashPassword, normalizeArabic } from './security.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

const DB_PATH = path.join(DATA_DIR, 'alghad.db');
export const db = new DatabaseSync(DB_PATH);

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('system_admin', 'school_admin', 'parent')),
    approval_status TEXT NOT NULL DEFAULT 'approved' CHECK (approval_status IN ('approved', 'pending', 'rejected')),
    full_name TEXT NOT NULL,
    phone TEXT,
    is_active INTEGER NOT NULL DEFAULT 1,
    failed_attempts INTEGER NOT NULL DEFAULT 0,
    locked_until TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS students (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    full_name TEXT NOT NULL,
    normalized_name TEXT NOT NULL,
    grade TEXT NOT NULL,
    section TEXT NOT NULL,
    avatar_url TEXT,
    parent_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS attachments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    stored_filename TEXT NOT NULL,
    original_name TEXT NOT NULL,
    mime_type TEXT NOT NULL,
    size_bytes INTEGER NOT NULL,
    uploaded_by_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    student_id INTEGER REFERENCES students(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS leave_requests (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
    parent_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    leave_type TEXT NOT NULL CHECK (leave_type IN ('sick', 'emergency', 'family', 'other')),
    reason TEXT NOT NULL,
    start_date TEXT NOT NULL,
    end_date TEXT NOT NULL,
    attachment_id INTEGER REFERENCES attachments(id) ON DELETE SET NULL,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'review_required', 'rejected')),
    admin_note TEXT,
    rejection_reason TEXT,
    reviewed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    reviewed_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS behavior_records (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
    action_type TEXT NOT NULL CHECK (action_type IN ('parent_summons', 'suspension', 'misconduct')),
    reason TEXT NOT NULL,
    suspension_days INTEGER,
    suspension_start TEXT,
    suspension_end TEXT,
    admin_instructions TEXT,
    recorded_date TEXT NOT NULL,
    staff_name TEXT NOT NULL,
    recorded_by_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS notifications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    recipient_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    student_id INTEGER REFERENCES students(id) ON DELETE CASCADE,
    type TEXT NOT NULL,
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    target_section TEXT NOT NULL DEFAULT 'notifications',
    related_id INTEGER,
    is_read INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS password_resets (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    email TEXT NOT NULL,
    student_name TEXT,
    code_hash TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'completed', 'expired')),
    expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS audit_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    actor_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    actor_name TEXT NOT NULL,
    actor_role TEXT NOT NULL,
    action TEXT NOT NULL,
    target_type TEXT NOT NULL,
    target_id TEXT,
    details TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS attendance_records (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
    attendance_date TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('present', 'absent_unexcused', 'absent_excused', 'late')),
    excuse_source TEXT,
    leave_request_id INTEGER REFERENCES leave_requests(id) ON DELETE SET NULL,
    notes TEXT,
    recorded_by_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    recorded_by_name TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(student_id, attendance_date)
  );

  CREATE INDEX IF NOT EXISTS idx_students_parent ON students(parent_user_id);
  CREATE INDEX IF NOT EXISTS idx_students_norm_name ON students(normalized_name);
  CREATE INDEX IF NOT EXISTS idx_leaves_student ON leave_requests(student_id);
  CREATE INDEX IF NOT EXISTS idx_leaves_status ON leave_requests(status);
  CREATE INDEX IF NOT EXISTS idx_behaviors_student ON behavior_records(student_id);
  CREATE INDEX IF NOT EXISTS idx_notifications_recipient ON notifications(recipient_user_id, is_read);
  CREATE INDEX IF NOT EXISTS idx_attendance_student_date ON attendance_records(student_id, attendance_date);
`);

// Ensure approval_status & require_login_approval columns exist on existing SQLite databases
const userCols = db.prepare(`PRAGMA table_info(users)`).all() as Array<{ name: string }>;
if (!userCols.some((c) => c.name === 'approval_status')) {
  db.exec(`ALTER TABLE users ADD COLUMN approval_status TEXT NOT NULL DEFAULT 'approved'`);
}
if (!userCols.some((c) => c.name === 'require_login_approval')) {
  db.exec(`ALTER TABLE users ADD COLUMN require_login_approval INTEGER NOT NULL DEFAULT 1`);
}

// Normalize any legacy grade/section labels to the school's middle-school structure
db.exec(`
  UPDATE students SET grade = 'الأول متوسط' WHERE grade = 'الصف الخامس الابتدائي';
  UPDATE students SET grade = 'الثاني متوسط' WHERE grade IN ('الصف السادس الابتدائي', 'الصف الثاني المتوسط');
  UPDATE students SET grade = 'الثالث متوسط' WHERE grade = 'الصف الثالث المتوسط';
  UPDATE students SET section = 'ألف' WHERE section = 'أ';
  UPDATE students SET section = 'باء' WHERE section = 'ب';
  UPDATE students SET section = 'جيم' WHERE section = 'ج';
`);

export function logAudit(params: {
  actorUserId: number | null;
  actorName: string;
  actorRole: string;
  action: string;
  targetType: string;
  targetId?: string | number | null;
  details: string;
}): void {
  db.prepare(
    `INSERT INTO audit_logs (actor_user_id, actor_name, actor_role, action, target_type, target_id, details)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(
    params.actorUserId,
    params.actorName,
    params.actorRole,
    params.action,
    params.targetType,
    params.targetId !== undefined && params.targetId !== null ? String(params.targetId) : null,
    params.details
  );
}

export function createNotification(params: {
  recipientUserId: number;
  studentId?: number | null;
  type: string;
  title: string;
  body: string;
  targetSection?: string;
  relatedId?: number | null;
}): number {
  const res = db
    .prepare(
      `INSERT INTO notifications (recipient_user_id, student_id, type, title, body, target_section, related_id)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      params.recipientUserId,
      params.studentId ?? null,
      params.type,
      params.title,
      params.body,
      params.targetSection ?? 'notifications',
      params.relatedId ?? null
    );
  return Number(res.lastInsertRowid);
}

export const MAX_DIRECTOR_ACCOUNTS = 2;

export function getActiveApprovedStaffCount(): number {
  const row = db
    .prepare(
      `SELECT COUNT(*) as c FROM users WHERE role IN ('system_admin', 'school_admin') AND is_active = 1 AND approval_status = 'approved'`
    )
    .get() as { c: number };
  return row.c;
}

export function getStaffUserIds(): number[] {
  const rows = db
    .prepare(
      `SELECT id FROM users WHERE role IN ('system_admin', 'school_admin') AND is_active = 1 AND approval_status = 'approved'`
    )
    .all() as Array<{ id: number }>;
  return rows.map((r) => r.id);
}

export function getSystemAdminIds(): number[] {
  const rows = db
    .prepare(`SELECT id FROM users WHERE role = 'system_admin' AND is_active = 1`)
    .all() as Array<{ id: number }>;
  return rows.map((r) => r.id);
}

export function seedInitialSchoolRecords(params: {
  adminUserId: number;
  adminName: string;
  starterPassword: string;
}): void {
  const existingStudents = db.prepare(`SELECT COUNT(*) as count FROM students`).get() as { count: number };
  if (existingStudents.count > 0) return;

  const parentHash = hashPassword(params.starterPassword);
  const staffId = params.adminUserId;
  const staffDisplayName = params.adminName;

  const sampleAccounts = [
    {
      parentEmail: 'parent1@alghad.edu',
      parentName: 'سعود محمد العتيبي',
      phone: '0554321001',
      studentName: 'فيصل سعود العتيبي',
      grade: 'الأول متوسط',
      section: 'ألف',
      avatarUrl: '/src/assets/images/student_avatar_boy_1797258471036.jpg',
    },
    {
      parentEmail: 'parent2@alghad.edu',
      parentName: 'نورة فهد القحطاني',
      phone: '0554321002',
      studentName: 'سارة عبدالمجيد القحطاني',
      grade: 'الثاني متوسط',
      section: 'باء',
      avatarUrl: '/src/assets/images/student_avatar_girl_1797258471876.jpg',
    },
    {
      parentEmail: 'parent3@alghad.edu',
      parentName: 'ماجد ناصر الدوسري',
      phone: '0554321003',
      studentName: 'عمر ماجد الدوسري',
      grade: 'الثالث متوسط',
      section: 'جيم',
      avatarUrl: '/src/assets/images/student_avatar_boy_1797258471036.jpg',
    },
  ];

  const createdStudents: Array<{ studentId: number; parentId: number; studentName: string }> = [];

  for (const acc of sampleAccounts) {
    const uRes = db
      .prepare(
        `INSERT INTO users (email, password_hash, role, full_name, phone, is_active)
         VALUES (?, ?, 'parent', ?, ?, 1)`
      )
      .run(acc.parentEmail.toLowerCase(), parentHash, acc.parentName, acc.phone);
    const parentId = Number(uRes.lastInsertRowid);

    const sRes = db
      .prepare(
        `INSERT INTO students (full_name, normalized_name, grade, section, avatar_url, parent_user_id)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(
        acc.studentName,
        normalizeArabic(acc.studentName),
        acc.grade,
        acc.section,
        acc.avatarUrl,
        parentId
      );
    const studentId = Number(sRes.lastInsertRowid);
    createdStudents.push({ studentId, parentId, studentName: acc.studentName });
  }

  const first = createdStudents[0];
  const second = createdStudents[1];
  const third = createdStudents[2];

  // Sample leave requests
  const l1 = db
    .prepare(
      `INSERT INTO leave_requests (student_id, parent_user_id, leave_type, reason, start_date, end_date, status, admin_note, reviewed_by, reviewed_at)
       VALUES (?, ?, 'sick', 'مراجعة طبية في عيادة العيون مع إرفاق الموعد الرسمي.', '2026-12-10', '2026-12-11', 'approved', 'نتمنى للطالب الشفاء العاجل، تم اعتماد الإجازة.', ?, datetime('now', '-2 days'))`
    )
    .run(first.studentId, first.parentId, staffId);

  const l2 = db
    .prepare(
      `INSERT INTO leave_requests (student_id, parent_user_id, leave_type, reason, start_date, end_date, status)
       VALUES (?, ?, 'family', 'ظرف عائلي طارئ يتطلب السفر خارج المدينة ليومين.', '2026-12-16', '2026-12-17', 'pending')`
    )
    .run(first.studentId, first.parentId);

  db.prepare(
    `INSERT INTO leave_requests (student_id, parent_user_id, leave_type, reason, start_date, end_date, status, admin_note, reviewed_by, reviewed_at)
     VALUES (?, ?, 'emergency', 'ظرف عائلي صباحي طارئ.', '2026-12-15', '2026-12-15', 'review_required', 'يرجى التواصل مع مكتب شؤون الطلبة لاستكمال النموذج.', ?, datetime('now', '-1 days'))`
  ).run(second.studentId, second.parentId, staffId);

  // Sample behavior records
  const b1 = db
    .prepare(
      `INSERT INTO behavior_records (student_id, action_type, reason, admin_instructions, recorded_date, staff_name, recorded_by_user_id)
       VALUES (?, 'parent_summons', 'التأخر المتكرر عن الطابور الصباحي خلال الأسبوع الحالي.', 'يرجى حضور ولي الأمر يوم الأحد الساعة 9:00 صباحاً لمكتب المرشد الطلابي.', '2026-12-13', ?, ?)`
    )
    .run(first.studentId, staffDisplayName, staffId);

  const b2 = db
    .prepare(
      `INSERT INTO behavior_records (student_id, action_type, reason, suspension_days, suspension_start, suspension_end, admin_instructions, recorded_date, staff_name, recorded_by_user_id)
       VALUES (?, 'suspension', 'مخالفة لوائح الانضباط المدرسي داخل الساحة.', 2, '2026-12-15', '2026-12-16', 'يتطلب حضور ولي الأمر للتوقيع على التعهد قبل عودة الطالب.', '2026-12-14', ?, ?)`
    )
    .run(third.studentId, staffDisplayName, staffId);

  // Notifications for parents & staff
  createNotification({
    recipientUserId: first.parentId,
    studentId: first.studentId,
    type: 'leave_approved',
    title: 'تمت الموافقة على طلب الإجازة',
    body: `تمت الموافقة على طلب الإجازة المرضية للطالب ${first.studentName} للفترة من 2026-12-10 إلى 2026-12-11.`,
    targetSection: 'leaves',
    relatedId: Number(l1.lastInsertRowid),
  });

  createNotification({
    recipientUserId: first.parentId,
    studentId: first.studentId,
    type: 'parent_summons',
    title: 'استدعاء ولي أمر',
    body: `يرجى الحضور لمدرسة الغد الأمثل بخصوص الطالب ${first.studentName}: التأخر المتكرر عن الطابور الصباحي.`,
    targetSection: 'behavior',
    relatedId: Number(b1.lastInsertRowid),
  });

  createNotification({
    recipientUserId: first.parentId,
    studentId: first.studentId,
    type: 'announcement',
    title: 'إعلان مدرسي: جدول الاختبارات الفصلية',
    body: 'تعلن إدارة مدرسة الغد الأمثل عن نشر جدول الاختبارات النهائية للفصل الدراسي الحالي، مع تمنياتنا لجميع الطلبة بالتوفيق.',
    targetSection: 'notifications',
  });

  createNotification({
    recipientUserId: third.parentId,
    studentId: third.studentId,
    type: 'suspension',
    title: 'إشعار قرار فصل الطالب',
    body: `تم تسجيل قرار فصل لمدة يومين للطالب ${third.studentName} يبدأ في 2026-12-15. يرجى مراجعة التفاصيل.`,
    targetSection: 'behavior',
    relatedId: Number(b2.lastInsertRowid),
  });

  // Sample attendance & absence records
  db.prepare(
    `INSERT INTO attendance_records (student_id, attendance_date, status, excuse_source, leave_request_id, notes, recorded_by_user_id, recorded_by_name)
     VALUES (?, '2026-12-10', 'absent_excused', 'leave_request', ?, 'غياب بعذر طبي معتمد.', ?, ?)`
  ).run(first.studentId, Number(l1.lastInsertRowid), staffId, staffDisplayName);

  db.prepare(
    `INSERT INTO attendance_records (student_id, attendance_date, status, excuse_source, leave_request_id, notes, recorded_by_user_id, recorded_by_name)
     VALUES (?, '2026-12-11', 'absent_excused', 'leave_request', ?, 'غياب بعذر طبي معتمد.', ?, ?)`
  ).run(first.studentId, Number(l1.lastInsertRowid), staffId, staffDisplayName);

  db.prepare(
    `INSERT INTO attendance_records (student_id, attendance_date, status, notes, recorded_by_user_id, recorded_by_name)
     VALUES (?, '2026-12-13', 'late', 'تأخر عن الطابور الصباحي بواقع 20 دقيقة.', ?, ?)`
  ).run(first.studentId, staffId, staffDisplayName);

  db.prepare(
    `INSERT INTO attendance_records (student_id, attendance_date, status, notes, recorded_by_user_id, recorded_by_name)
     VALUES (?, '2026-12-14', 'present', 'حضور منتظم.', ?, ?)`
  ).run(first.studentId, staffId, staffDisplayName);

  db.prepare(
    `INSERT INTO attendance_records (student_id, attendance_date, status, notes, recorded_by_user_id, recorded_by_name)
     VALUES (?, '2026-12-14', 'absent_unexcused', 'لم يحضر الطالب في الحصة الأولى دون إشعار مسبق.', ?, ?)`
  ).run(second.studentId, staffId, staffDisplayName);

  createNotification({
    recipientUserId: second.parentId,
    studentId: second.studentId,
    type: 'absence_alert',
    title: 'إشعار غياب طالب بدون عذر',
    body: `تم تسجيل غياب بدون عذر للطالبة ${second.studentName} بتاريخ 2026-12-14. يمكنكم تقديم طلب إجازة أو مراجعة سجل الغيابات.`,
    targetSection: 'attendance',
  });

  createNotification({
    recipientUserId: params.adminUserId,
    studentId: first.studentId,
    type: 'leave_submitted',
    title: 'طلب إجازة جديد قيد المراجعة',
    body: `قدّم ولي أمر الطالب ${first.studentName} طلب إجازة عائلية جديد.`,
    targetSection: 'admin_leaves',
    relatedId: Number(l2.lastInsertRowid),
  });

  logAudit({
    actorUserId: params.adminUserId,
    actorName: params.adminName,
    actorRole: 'system_admin',
    action: 'INITIAL_SEED',
    targetType: 'system',
    details: 'تهيئة الحسابات النموذجية الأولية لمدرسة الغد الأمثل.',
  });
}
