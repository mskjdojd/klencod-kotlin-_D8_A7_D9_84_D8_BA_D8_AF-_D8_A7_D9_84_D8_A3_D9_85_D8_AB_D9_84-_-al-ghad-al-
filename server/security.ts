import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const SESSION_SECRET =
  process.env.SESSION_SECRET && process.env.SESSION_SECRET.trim().length >= 16
    ? process.env.SESSION_SECRET.trim()
    : crypto.randomBytes(32).toString('hex');

export const UPLOADS_DIR = path.resolve(process.cwd(), 'uploads');
if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

export function hashCode(code: string): string {
  return crypto.createHmac('sha256', SESSION_SECRET).update(code).digest('hex');
}

export interface SessionPayload {
  userId: number;
  role: 'system_admin' | 'school_admin' | 'parent';
  studentId: number | null;
  exp: number;
}

export function signSessionToken(payload: Omit<SessionPayload, 'exp'>, ttlMs = 7 * 24 * 60 * 60 * 1000): string {
  const fullPayload: SessionPayload = {
    ...payload,
    exp: Date.now() + ttlMs,
  };
  const encoded = Buffer.from(JSON.stringify(fullPayload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifySessionToken(token: string): SessionPayload | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;
  const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as SessionPayload;
    if (!parsed || typeof parsed.userId !== 'number' || typeof parsed.exp !== 'number') {
      return null;
    }
    if (Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function normalizeArabic(input: string): string {
  return input
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .toLowerCase();
}

export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

export function hasTriPartName(name: string): boolean {
  const words = name.trim().split(/\s+/).filter(Boolean);
  return words.length >= 3;
}

export const PASSWORD_POLICY_MESSAGE =
  'يجب أن تتكون كلمة المرور من 4 أحرف ورقمين (6 خانات إجمالاً) بأي ترتيب.';

export function isValidSchoolPassword(password: string): boolean {
  if (typeof password !== 'string') return false;
  const chars = Array.from(password);
  if (chars.length !== 6) return false;
  let letterCount = 0;
  let digitCount = 0;
  for (const ch of chars) {
    if (/[0-9\u0660-\u0669]/.test(ch)) {
      digitCount += 1;
    } else if (/^\p{L}$/u.test(ch)) {
      letterCount += 1;
    } else {
      return false;
    }
  }
  return letterCount === 4 && digitCount === 2;
}

export const SCHOOL_GRADES = ['الأول متوسط', 'الثاني متوسط', 'الثالث متوسط'] as const;
export const SCHOOL_SECTIONS = ['ألف', 'باء', 'جيم'] as const;

export function isValidGrade(grade: string): boolean {
  return (SCHOOL_GRADES as readonly string[]).includes(grade.trim());
}

export function isValidSection(section: string): boolean {
  return (SCHOOL_SECTIONS as readonly string[]).includes(section.trim());
}

const ALLOWED_MIME_EXT: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'application/pdf': '.pdf',
};

function matchesMagicBytes(buf: Buffer, mime: string): boolean {
  if (buf.length < 8) return false;
  if (mime === 'image/jpeg' || mime === 'image/jpg') {
    return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  }
  if (mime === 'image/png') {
    return buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
  }
  if (mime === 'image/webp') {
    return (
      buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buf.subarray(8, 12).toString('ascii') === 'WEBP'
    );
  }
  if (mime === 'application/pdf') {
    return buf.subarray(0, 4).toString('ascii') === '%PDF';
  }
  return false;
}

export function saveValidatedAttachment(
  originalName: string,
  mimeType: string,
  base64Payload: string
): { storedFilename: string; cleanOriginalName: string; mimeType: string; sizeBytes: number } {
  const normalizedMime = mimeType.toLowerCase().trim();
  const ext = ALLOWED_MIME_EXT[normalizedMime];
  if (!ext) {
    throw new Error('نوع الملف غير مدعوم. يُسمح فقط بصور JPG/PNG/WEBP أو مستندات PDF.');
  }
  const cleanBase64 = base64Payload.includes(',') ? base64Payload.split(',')[1] : base64Payload;
  const buffer = Buffer.from(cleanBase64, 'base64');
  if (!buffer.length || buffer.length > 5 * 1024 * 1024) {
    throw new Error('حجم الملف يجب أن لا يتجاوز 5 ميجابايت.');
  }
  if (!matchesMagicBytes(buffer, normalizedMime)) {
    throw new Error('محتوى الملف لا يطابق الصيغة المعلنة.');
  }
  const storedFilename = `${crypto.randomUUID()}${ext}`;
  const targetPath = path.resolve(UPLOADS_DIR, storedFilename);
  if (!targetPath.startsWith(UPLOADS_DIR + path.sep)) {
    throw new Error('مسار تخزين غير صالح.');
  }
  fs.writeFileSync(targetPath, buffer);
  const cleanOriginalName = path.basename(originalName || `attachment${ext}`).slice(0, 120);
  return {
    storedFilename,
    cleanOriginalName,
    mimeType: normalizedMime === 'image/jpg' ? 'image/jpeg' : normalizedMime,
    sizeBytes: buffer.length,
  };
}

export function resolveSafeUploadPath(storedFilename: string): string | null {
  const base = path.basename(storedFilename);
  const resolved = path.resolve(UPLOADS_DIR, base);
  if (!resolved.startsWith(UPLOADS_DIR + path.sep)) {
    return null;
  }
  return resolved;
}
