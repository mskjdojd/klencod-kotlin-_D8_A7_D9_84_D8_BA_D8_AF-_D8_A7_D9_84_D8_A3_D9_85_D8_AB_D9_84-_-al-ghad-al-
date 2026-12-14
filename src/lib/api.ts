let memoryToken: string | null = null;

export function setAuthToken(token: string | null): void {
  memoryToken = token;
}

export function getAuthToken(): string | null {
  return memoryToken;
}

export async function apiRequest<T>(
  url: string,
  options: RequestInit = {}
): Promise<T> {
  const headers = new Headers(options.headers || {});
  if (options.body && !(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (memoryToken && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${memoryToken}`);
  }

  const res = await fetch(url, {
    ...options,
    headers,
    credentials: 'include',
  });

  const text = await res.text();
  let data: Record<string, unknown> = {};
  if (text) {
    try {
      data = JSON.parse(text) as Record<string, unknown>;
    } catch {
      data = {};
    }
  }

  if (!res.ok) {
    const message = typeof data.error === 'string' ? data.error : 'حدث خطأ أثناء الاتصال بالخادم.';
    throw new Error(message);
  }

  return data as T;
}

export function fileToBase64(file: File): Promise<{
  originalName: string;
  mimeType: string;
  base64Data: string;
}> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      resolve({
        originalName: file.name,
        mimeType: file.type,
        base64Data: String(reader.result || ''),
      });
    };
    reader.onerror = () => reject(new Error('تعذر قراءة الملف المحدد.'));
    reader.readAsDataURL(file);
  });
}

export function formatArabicDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const normalized = iso.includes('T') ? iso : iso.replace(' ', 'T') + 'Z';
  const d = new Date(normalized);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat('ar-SA', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(d);
}

export function formatArabicDate(dateStr: string | null | undefined): string {
  if (!dateStr) return '—';
  const d = new Date(dateStr.includes('T') ? dateStr : `${dateStr}T00:00:00`);
  if (Number.isNaN(d.getTime())) return dateStr;
  return new Intl.DateTimeFormat('ar-SA', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  }).format(d);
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
