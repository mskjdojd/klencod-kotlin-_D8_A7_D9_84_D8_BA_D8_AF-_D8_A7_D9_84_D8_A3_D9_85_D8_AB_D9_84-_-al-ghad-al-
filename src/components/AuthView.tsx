import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  GraduationCap,
  KeyRound,
  Lock,
  Mail,
  Moon,
  Phone,
  ShieldCheck,
  Sparkles,
  Sun,
  User,
  UserPlus,
} from 'lucide-react';
import {
  apiRequest,
  isValidSchoolPassword,
  PASSWORD_POLICY_MESSAGE,
  setAuthToken,
} from '../lib/api';
import {
  SCHOOL_GRADES,
  SCHOOL_SECTIONS,
  type StudentProfile,
  type UserAccount,
} from '../types';
import { BrandMark } from './BrandMark';
import { PWAInstallButton } from './PWAControls';

interface AuthViewProps {
  needsSetup: boolean;
  hasEnvPasscode: boolean;
  activeStaffCount?: number;
  maxStaffAccounts?: number;
  staffLimitReached?: boolean;
  isDark: boolean;
  onToggleTheme: () => void;
  onAuthenticated: (user: UserAccount, student: StudentProfile | null) => void;
}

type AuthScreen = 'login' | 'staff_request' | 'forgot' | 'reset';

export const AuthView: React.FC<AuthViewProps> = ({
  needsSetup,
  hasEnvPasscode,
  activeStaffCount = 0,
  maxStaffAccounts = 2,
  staffLimitReached = false,
  isDark,
  onToggleTheme,
  onAuthenticated,
}) => {
  const [screen, setScreen] = useState<AuthScreen>('login');
  const [loginMode, setLoginMode] = useState<'parent' | 'staff'>('parent');

  // Passwordless parent/student login state
  const [studentName, setStudentName] = useState('');
  const [studentGrade, setStudentGrade] = useState<string>(SCHOOL_GRADES[0]);
  const [studentSection, setStudentSection] = useState<string>(SCHOOL_SECTIONS[0]);
  const [disambiguationChoices, setDisambiguationChoices] = useState<
    Array<{ grade: string; section: string }>
  >([]);
  const [selectedChoiceIdx, setSelectedChoiceIdx] = useState<number>(0);

  // Staff / Director / App Head login state
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // Staff approval request state
  const [reqFullName, setReqFullName] = useState('');
  const [reqEmail, setReqEmail] = useState('');
  const [reqPhone, setReqPhone] = useState('');
  const [reqPassword, setReqPassword] = useState('');
  const [showReqPassword, setShowReqPassword] = useState(false);

  // First-run setup state
  const [setupFullName, setSetupFullName] = useState('');
  const [setupEmail, setSetupEmail] = useState('');
  const [setupPassword, setSetupPassword] = useState('');
  const [setupPasscode, setSetupPasscode] = useState('');
  const [seedDemoData, setSeedDemoData] = useState(true);
  const [starterParentPassword, setStarterParentPassword] = useState('');

  // Staff password recovery state
  const [recoveryEmail, setRecoveryEmail] = useState('');
  const [recoveryCode, setRecoveryCode] = useState('');
  const [newPassword, setNewPassword] = useState('');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);
  const [awaitingApproval, setAwaitingApproval] = useState(false);
  const [heroImgError, setHeroImgError] = useState(false);

  useEffect(() => {
    if (!awaitingApproval || screen !== 'login' || loginMode !== 'staff' || !email.trim() || !password) {
      return;
    }
    const timer = window.setInterval(async () => {
      try {
        const res = await fetch('/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({
            loginMode: 'staff',
            email: email.trim(),
            password,
          }),
        });
        if (res.ok) {
          const data = (await res.json().catch(() => ({}))) as {
            token?: string;
            user?: UserAccount;
            student?: StudentProfile | null;
          };
          if (data.token && data.user) {
            setAwaitingApproval(false);
            setAuthToken(data.token);
            onAuthenticated(data.user, data.student ?? null);
          }
        }
      } catch {
        // ignore transient network check while waiting
      }
    }, 3500);
    return () => window.clearInterval(timer);
  }, [awaitingApproval, screen, loginMode, email, password, onAuthenticated]);

  const handleBootstrapSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!isValidSchoolPassword(setupPassword)) {
      setError(PASSWORD_POLICY_MESSAGE);
      return;
    }
    if (seedDemoData && !isValidSchoolPassword(starterParentPassword)) {
      setError('كلمة المرور المبدئية للإدارة النموذجية يجب أن تتكون من 4 أحرف ورقمين بأي ترتيب.');
      return;
    }
    setLoading(true);
    try {
      const res = await apiRequest<{
        token: string;
        user: UserAccount;
        student: StudentProfile | null;
      }>('/api/auth/bootstrap', {
        method: 'POST',
        body: JSON.stringify({
          fullName: setupFullName,
          email: setupEmail,
          password: setupPassword,
          passcode: hasEnvPasscode ? setupPasscode : undefined,
          seedDemoData,
          starterParentPassword: seedDemoData ? starterParentPassword : undefined,
        }),
      });
      setAuthToken(res.token);
      onAuthenticated(res.user, res.student);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إكمال التفعيل الأولي.');
    } finally {
      setLoading(false);
    }
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfoMessage(null);

    if (loginMode === 'parent') {
      if (studentName.trim().split(/\s+/).filter(Boolean).length < 3) {
        setError('يرجى إدخال اسم الطالب الثلاثي كاملاً (ثلاث كلمات على الأقل).');
        return;
      }
    } else if (!email.trim() || !password) {
      setError('يرجى إدخال البريد الإلكتروني وكلمة المرور.');
      return;
    }

    setLoading(true);
    try {
      const chosen =
        disambiguationChoices.length > 0 ? disambiguationChoices[selectedChoiceIdx] : undefined;

      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          loginMode,
          studentName: loginMode === 'parent' ? studentName.trim() : undefined,
          grade: loginMode === 'parent' ? (chosen ? chosen.grade : studentGrade) : undefined,
          section: loginMode === 'parent' ? (chosen ? chosen.section : studentSection) : undefined,
          email: loginMode === 'staff' ? email.trim() : undefined,
          password: loginMode === 'staff' ? password : undefined,
        }),
      });

      const data = (await res.json().catch(() => ({}))) as {
        token?: string;
        user?: UserAccount;
        student?: StudentProfile | null;
        error?: string;
        awaitingApproval?: boolean;
        requiresDisambiguation?: boolean;
        choices?: Array<{ grade: string; section: string }>;
      };

      if (!res.ok) {
        if (data.awaitingApproval) {
          setAwaitingApproval(true);
          setInfoMessage(
            data.error ||
              'تم إرسال إشعار للرئيس (صاحب جميع المسؤوليات). سيتم تسجيل دخولك تلقائياً فور موافقته.'
          );
          setError(null);
          return;
        }
        setAwaitingApproval(false);
        if (data.requiresDisambiguation && Array.isArray(data.choices)) {
          setDisambiguationChoices(data.choices);
          setSelectedChoiceIdx(0);
        }
        setError(data.error || 'تعذر تسجيل الدخول.');
        return;
      }

      if (data.token && data.user) {
        setAwaitingApproval(false);
        setAuthToken(data.token);
        onAuthenticated(data.user, data.student ?? null);
      }
    } catch {
      setError('حدث خطأ أثناء الاتصال بالخادم.');
    } finally {
      setLoading(false);
    }
  };

  const handleStaffRequestSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfoMessage(null);
    if (reqFullName.trim().length < 3) {
      setError('يرجى إدخال الاسم الكامل.');
      return;
    }
    if (!isValidSchoolPassword(reqPassword)) {
      setError(PASSWORD_POLICY_MESSAGE);
      return;
    }
    setLoading(true);
    try {
      const res = await apiRequest<{
        message: string;
        promotedToPresident?: boolean;
        token?: string;
        user?: UserAccount;
        student?: StudentProfile | null;
      }>('/api/auth/staff-request', {
        method: 'POST',
        body: JSON.stringify({
          fullName: reqFullName.trim(),
          email: reqEmail.trim(),
          phone: reqPhone.trim() || undefined,
          password: reqPassword,
        }),
      });
      if (res.promotedToPresident && res.token && res.user) {
        setAuthToken(res.token);
        onAuthenticated(res.user, res.student ?? null);
        return;
      }
      setInfoMessage(res.message);
      setEmail(reqEmail.trim());
      setPassword(reqPassword);
      setAwaitingApproval(true);
      setReqFullName('');
      setReqEmail('');
      setReqPhone('');
      setReqPassword('');
      setScreen('login');
      setLoginMode('staff');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إرسال طلب الاعتماد.');
    } finally {
      setLoading(false);
    }
  };

  const handleForgotSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfoMessage(null);
    if (!recoveryEmail.trim()) {
      setError('يرجى إدخال البريد الإلكتروني المسجل للإدارة.');
      return;
    }
    setLoading(true);
    try {
      const res = await apiRequest<{ message: string }>('/api/auth/forgot-password', {
        method: 'POST',
        body: JSON.stringify({ email: recoveryEmail.trim() }),
      });
      setInfoMessage(res.message);
      setScreen('reset');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إرسال طلب الاستعادة.');
    } finally {
      setLoading(false);
    }
  };

  const handleResetSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfoMessage(null);
    if (!isValidSchoolPassword(newPassword)) {
      setError(PASSWORD_POLICY_MESSAGE);
      return;
    }
    setLoading(true);
    try {
      const res = await apiRequest<{ message: string }>('/api/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify({
          email: recoveryEmail.trim(),
          code: recoveryCode.trim(),
          newPassword,
        }),
      });
      setInfoMessage(res.message);
      setEmail(recoveryEmail.trim());
      setPassword('');
      setScreen('login');
      setLoginMode('staff');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تعيين كلمة المرور.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F5F7FA] dark:bg-[#070E1A] flex flex-col lg:grid lg:grid-cols-12">
      {/* Right / Form Column (in RTL this sits on the right) */}
      <div className="lg:col-span-6 xl:col-span-5 relative flex flex-col justify-between p-5 sm:p-8 lg:p-10 bg-white dark:bg-[#0C1628] border-b lg:border-b-0 lg:border-l border-slate-200/80 dark:border-navy-800/80 overflow-y-auto">
        {/* Subtle top gold hairline accent */}
        <div className="pointer-events-none absolute top-0 left-0 right-0 h-1 bg-gradient-to-l from-navy-900 via-gold-500 to-navy-900" />

        {/* Header Bar */}
        <div className="flex items-center justify-between gap-4 pt-1">
          <div className="flex items-center gap-3">
            <BrandMark size="md" />
            <div>
              <span className="block text-xl font-bold tracking-tight text-navy-900 dark:text-white leading-tight font-display">
                الغد الأمثل
              </span>
              <span className="block text-xs font-bold text-gold-600 dark:text-gold-400">
                معاً نحو مستقبل تعليمي أفضل
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <PWAInstallButton />
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label="تبديل المظهر الليلي والنهاري"
              className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-slate-300 dark:border-navy-700 bg-slate-100 dark:bg-navy-900 text-slate-800 dark:text-slate-100 hover:border-gold-500 transition-colors"
            >
              {isDark ? <Sun className="h-4 w-4 text-gold-400" /> : <Moon className="h-4 w-4 text-navy-900" />}
            </button>
          </div>
        </div>

        {/* Main Form Container */}
        <div className="my-auto py-7 w-full max-w-[440px] mx-auto">
          {needsSetup ? (
            <div className="rounded-2xl border border-slate-300 dark:border-navy-700 bg-slate-50 dark:bg-navy-950/80 p-6 shadow-sm">
              <div className="mb-5">
                <span className="text-xs font-bold text-gold-600 dark:text-gold-400">
                  التسجيل الأول في المنصة
                </span>
                <h1 className="mt-1 text-2xl font-bold text-navy-900 dark:text-white font-display">
                  إنشاء حساب الرئيس (صاحب جميع المسؤوليات)
                </h1>
                <p className="mt-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 leading-relaxed">
                  أول حساب يسجل دخول في المنصة يكون هو الرئيس وصاحب جميع المسؤوليات والصلاحيات الكاملة، ولن يتمكن أي حساب إداري آخر من تسجيل الدخول إلا بموافقته.
                </p>
              </div>

              {error && (
                <div className="mb-4 flex items-start gap-2.5 rounded-xl border border-red-300 dark:border-red-900/70 bg-red-50 dark:bg-red-950/40 p-3.5 text-xs font-medium text-red-700 dark:text-red-300">
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              <form onSubmit={handleBootstrapSubmit} className="space-y-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                    الاسم الكامل للرئيس *
                  </label>
                  <div className="relative">
                    <User className="absolute right-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-navy-700 dark:text-gold-400" />
                    <input
                      type="text"
                      required
                      value={setupFullName}
                      onChange={(e) => setSetupFullName(e.target.value)}
                      placeholder="أدخل الاسم الكامل للرئيس"
                      className="w-full rounded-xl border border-slate-300 dark:border-navy-700 bg-white dark:bg-navy-900/80 pr-10 pl-4 py-2.5 text-sm text-slate-900 dark:text-white placeholder:text-slate-500 dark:placeholder:text-slate-400 focus:border-gold-500 focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                    البريد الإلكتروني الرسمي للرئيس *
                  </label>
                  <div className="relative">
                    <Mail className="absolute right-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-navy-700 dark:text-gold-400" />
                    <input
                      type="email"
                      required
                      dir="ltr"
                      value={setupEmail}
                      onChange={(e) => setSetupEmail(e.target.value)}
                      placeholder="president@alghad.edu"
                      className="w-full rounded-xl border border-slate-300 dark:border-navy-700 bg-white dark:bg-navy-900/80 pr-10 pl-4 py-2.5 text-sm text-left text-slate-900 dark:text-white placeholder:text-slate-500 dark:placeholder:text-slate-400 focus:border-gold-500 focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                    كلمة مرور الرئيس (4 أحرف ورقمين بأي ترتيب) *
                  </label>
                  <div className="relative">
                    <Lock className="absolute right-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-navy-700 dark:text-gold-400" />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={6}
                      maxLength={6}
                      dir="ltr"
                      value={setupPassword}
                      onChange={(e) => setSetupPassword(e.target.value)}
                      placeholder="مثال: ab12cd"
                      className="w-full rounded-xl border border-slate-300 dark:border-navy-700 bg-white dark:bg-navy-900/80 pr-10 pl-10 py-2.5 text-sm text-left text-slate-900 dark:text-white focus:border-gold-500 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((p) => !p)}
                      className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-600 dark:text-slate-300 hover:text-navy-900 dark:hover:text-gold-300"
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                {hasEnvPasscode && (
                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                      رمز التفعيل الإداري (ADMIN_PASSCODE) *
                    </label>
                    <input
                      type="password"
                      required
                      value={setupPasscode}
                      onChange={(e) => setSetupPasscode(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 dark:border-navy-700 bg-white dark:bg-navy-900/80 px-4 py-2.5 text-sm text-slate-900 dark:text-white focus:border-gold-500 focus:outline-none"
                    />
                  </div>
                )}

                <div className="gold-note-box space-y-3">
                  <label className="flex items-start gap-3 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={seedDemoData}
                      onChange={(e) => setSeedDemoData(e.target.checked)}
                      className="mt-1 h-4 w-4 rounded border-gold-500 text-navy-900 focus:ring-gold-500"
                    />
                    <span className="text-xs font-medium leading-relaxed">
                      إنشاء بيانات مدرسة متوسطة متكاملة للبدء الفوري (الأول والثاني والثالث متوسط، شعب ألف وباء وجيم)
                    </span>
                  </label>

                  {seedDemoData && (
                    <div>
                      <label className="block text-xs font-semibold mb-1">
                        كلمة المرور المبدئية للبيانات النموذجية (4 أحرف ورقمين) *
                      </label>
                      <input
                        type="password"
                        required
                        minLength={6}
                        maxLength={6}
                        dir="ltr"
                        value={starterParentPassword}
                        onChange={(e) => setStarterParentPassword(e.target.value)}
                        placeholder="مثال: ab12cd أو 12abcd"
                        className="w-full rounded-xl border border-gold-400/70 bg-white dark:bg-navy-950 px-3.5 py-2 text-sm text-left text-slate-900 dark:text-white focus:border-navy-900 focus:outline-none"
                      />
                    </div>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full rounded-xl bg-gradient-to-l from-navy-900 to-navy-800 hover:from-navy-800 hover:to-navy-700 dark:from-gold-500 dark:to-gold-400 text-white dark:text-navy-950 py-3 px-4 text-sm font-bold transition-all shadow-md disabled:opacity-60 min-h-[46px]"
                >
                  {loading ? 'جاري تفعيل حساب الرئيس...' : 'تفعيل حساب الرئيس والدخول بكامل الصلاحيات'}
                </button>
              </form>
            </div>
          ) : screen === 'login' ? (
            <div>
              {/* Title Block */}
              <div className="mb-6">
                <div className="inline-flex items-center gap-1.5 text-xs font-bold text-gold-600 dark:text-gold-400 mb-1.5">
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>بوابة الدخول الذكية والموحدة</span>
                </div>
                <h1 className="text-2xl sm:text-3xl font-bold text-navy-900 dark:text-white font-display leading-snug">
                  تسجيل الدخول إلى المنصة
                </h1>
                <p className="mt-1.5 text-xs sm:text-sm font-medium text-slate-600 dark:text-slate-300">
                  اختر فئة الحساب للمتابعة بسرعة وأمان عبر بوابة مدرسة الغد الأمثل
                </p>
              </div>

              {/* Elevated Role Selector Cards */}
              <div className="mb-6 grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setLoginMode('parent');
                    setError(null);
                    setDisambiguationChoices([]);
                  }}
                  className={`group text-right rounded-2xl p-3.5 border transition-all duration-200 ${
                    loginMode === 'parent'
                      ? 'border-gold-500 bg-gradient-to-br from-navy-900 to-navy-800 text-white shadow-lg shadow-navy-900/15 dark:shadow-none'
                      : 'border-slate-300 dark:border-navy-700 bg-slate-100/90 dark:bg-navy-900/60 text-slate-800 dark:text-slate-100 hover:border-gold-500'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <div
                      className={`h-9 w-9 rounded-xl flex items-center justify-center transition-colors ${
                        loginMode === 'parent'
                          ? 'bg-gold-500 text-navy-950'
                          : 'bg-emerald-100 dark:bg-emerald-950/80 text-emerald-800 dark:text-emerald-300'
                      }`}
                    >
                      <GraduationCap className="h-5 w-5" />
                    </div>
                  </div>
                  <span className="block text-xs sm:text-sm font-bold leading-tight">
                    ولي الأمر والطالب
                  </span>
                  <span
                    className={`mt-1 block text-[11px] leading-snug ${
                      loginMode === 'parent'
                        ? 'text-gold-300 font-semibold'
                        : 'text-slate-600 dark:text-slate-300 font-medium'
                    }`}
                  >
                    دخول فوري بدون كلمة مرور أو إذن مسبق
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setLoginMode('staff');
                    setError(null);
                  }}
                  className={`group text-right rounded-2xl p-3.5 border transition-all duration-200 ${
                    loginMode === 'staff'
                      ? 'border-gold-500 bg-gradient-to-br from-navy-900 to-navy-800 text-white shadow-lg shadow-navy-900/15 dark:shadow-none'
                      : 'border-slate-300 dark:border-navy-700 bg-slate-100/90 dark:bg-navy-900/60 text-slate-800 dark:text-slate-100 hover:border-gold-500'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <div
                      className={`h-9 w-9 rounded-xl flex items-center justify-center transition-colors ${
                        loginMode === 'staff'
                          ? 'bg-gold-500 text-navy-950'
                          : 'bg-navy-100 dark:bg-navy-800 text-navy-900 dark:text-gold-300'
                      }`}
                    >
                      <ShieldCheck className="h-5 w-5" />
                    </div>
                  </div>
                  <span className="block text-xs sm:text-sm font-bold leading-tight">
                    الإدارة والمدير
                  </span>
                  <span
                    className={`mt-1 block text-[11px] leading-snug ${
                      loginMode === 'staff'
                        ? 'text-gold-300 font-semibold'
                        : 'text-slate-600 dark:text-slate-300 font-medium'
                    }`}
                  >
                    حسابان كحد أقصى · كلمة مرور + موافقة
                  </span>
                </button>
              </div>

              {error && (
                <div className="mb-4 flex items-start gap-2.5 rounded-xl border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/60 p-3.5 text-xs sm:text-sm font-semibold text-red-800 dark:text-red-200">
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              {awaitingApproval && loginMode === 'staff' ? (
                <div className="mb-4 gold-note-box p-4 space-y-3 text-xs sm:text-sm">
                  <div className="flex items-start gap-2.5">
                    <Clock className="h-5 w-5 text-gold-600 dark:text-gold-300 shrink-0 mt-0.5 animate-pulse" />
                    <div className="space-y-1">
                      <strong className="block text-navy-900 dark:text-gold-300">
                        بانتظار موافقة الرئيس (صاحب جميع المسؤوليات)
                      </strong>
                      <p className="text-xs leading-relaxed">
                        {infoMessage ||
                          'تم إشعار الرئيس بطلب دخولك الآن. سيتم فتح لوحة التحكم تلقائياً فور ضغط الرئيس على زر الموافقة.'}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={(ev) => handleLoginSubmit(ev as unknown as React.FormEvent)}
                      disabled={loading}
                      className="rounded-xl bg-navy-900 dark:bg-gold-500 text-white dark:text-navy-950 px-3.5 py-2 text-xs font-bold"
                    >
                      {loading ? 'جاري التحقق...' : 'التحقق من الموافقة والدخول الآن'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setAwaitingApproval(false);
                        setInfoMessage(null);
                      }}
                      className="rounded-xl border border-slate-300 dark:border-navy-700 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200"
                    >
                      إلغاء الانتظار
                    </button>
                  </div>
                </div>
              ) : (
                infoMessage && (
                  <div className="mb-4 gold-note-box flex items-start gap-2.5 text-xs sm:text-sm font-medium">
                    <CheckCircle2 className="h-4 w-4 text-emerald-700 dark:text-gold-300 shrink-0 mt-0.5" />
                    <span>{infoMessage}</span>
                  </div>
                )
              )}

              {/* Login Card */}
              <div className="rounded-2xl border border-slate-300 dark:border-navy-700 bg-slate-50 dark:bg-navy-950/80 p-5 sm:p-6 shadow-sm space-y-4">
                <form onSubmit={handleLoginSubmit} className="space-y-4">
                  {loginMode === 'parent' ? (
                    <>
                      <div>
                        <label className="block text-xs font-bold text-navy-900 dark:text-gold-300 mb-2">
                          اسم الطالب الثلاثي <span className="text-red-600 dark:text-red-400">*</span>
                        </label>
                        <div className="relative">
                          <div className="absolute right-2.5 top-1/2 -translate-y-1/2 h-8 w-8 rounded-lg bg-emerald-100 dark:bg-emerald-950/80 border border-emerald-300 dark:border-emerald-700 flex items-center justify-center">
                            <User className="h-4 w-4 text-emerald-800 dark:text-emerald-300" />
                          </div>
                          <input
                            type="text"
                            required
                            autoComplete="name"
                            value={studentName}
                            onChange={(e) => {
                              setStudentName(e.target.value);
                              if (disambiguationChoices.length > 0) setDisambiguationChoices([]);
                            }}
                            placeholder="اكتب اسم الطالب الثلاثي مثل: فيصل سعود العتيبي"
                            className="w-full rounded-xl border border-slate-300 dark:border-navy-700 bg-white dark:bg-navy-900 pr-13 pl-4 py-3.5 text-sm font-semibold text-slate-900 dark:text-white placeholder:text-slate-500 dark:placeholder:text-slate-400 placeholder:font-normal focus:border-gold-500 focus:ring-2 focus:ring-gold-500/20 focus:outline-none transition-all"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="block text-xs font-bold text-navy-900 dark:text-gold-300 mb-1.5">
                            الصف الدراسي
                          </label>
                          <select
                            value={studentGrade}
                            onChange={(e) => setStudentGrade(e.target.value)}
                            className="w-full rounded-xl border border-slate-300 dark:border-navy-700 bg-white dark:bg-navy-900 px-3 py-2.5 text-xs sm:text-sm font-semibold text-slate-900 dark:text-white focus:border-gold-500 focus:outline-none"
                          >
                            {SCHOOL_GRADES.map((g) => (
                              <option key={g} value={g}>
                                {g}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="block text-xs font-bold text-navy-900 dark:text-gold-300 mb-1.5">
                            الشعبة
                          </label>
                          <select
                            value={studentSection}
                            onChange={(e) => setStudentSection(e.target.value)}
                            className="w-full rounded-xl border border-slate-300 dark:border-navy-700 bg-white dark:bg-navy-900 px-3 py-2.5 text-xs sm:text-sm font-semibold text-slate-900 dark:text-white focus:border-gold-500 focus:outline-none"
                          >
                            {SCHOOL_SECTIONS.map((sec) => (
                              <option key={sec} value={sec}>
                                شعبة {sec}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>

                      {disambiguationChoices.length > 0 && (
                        <div>
                          <label className="block text-xs font-bold text-navy-900 dark:text-gold-300 mb-1.5">
                            اختر الصف والشعبة لتحديد الطالب بدقة *
                          </label>
                          <select
                            value={selectedChoiceIdx}
                            onChange={(e) => setSelectedChoiceIdx(Number(e.target.value))}
                            className="w-full rounded-xl border border-gold-500 bg-white dark:bg-navy-900 px-3.5 py-3 text-sm font-semibold text-slate-900 dark:text-white focus:outline-none"
                          >
                            {disambiguationChoices.map((ch, idx) => (
                              <option key={`${ch.grade}-${ch.section}`} value={idx}>
                                {ch.grade} — شعبة {ch.section}
                              </option>
                            ))}
                          </select>
                        </div>
                      )}

                      {/* Gold-framed Note Box */}
                      <div className="gold-note-box text-xs leading-relaxed space-y-1">
                        <span className="block font-bold text-navy-900 dark:text-gold-300">
                          ملاحظة الدخول المباشر للطلاب وأولياء الأمور:
                        </span>
                        <p>
                          يمكن للطالب أو ولي الأمر الدخول فوراً بكتابة اسم الطالب الثلاثي واختيار الصف والشعبة بدون كلمة مرور وبدون الحاجة لإذن أو إضافة مسبقة من المدير.
                        </p>
                      </div>

                      <button
                        type="submit"
                        disabled={loading}
                        className="w-full rounded-xl bg-gradient-to-l from-navy-900 via-navy-800 to-navy-900 hover:from-navy-800 hover:to-navy-700 dark:from-gold-500 dark:to-gold-400 dark:hover:from-gold-400 dark:hover:to-gold-300 text-white dark:text-navy-950 py-3.5 px-4 text-sm font-bold transition-all shadow-md shadow-navy-900/15 disabled:opacity-60 min-h-[50px]"
                      >
                        {loading ? 'جاري فتح بوابة الطالب...' : 'دخول فوري إلى بوابة الطالب وولي الأمر'}
                      </button>
                    </>
                  ) : (
                    <>
                      <div>
                        <label className="block text-xs font-bold text-navy-900 dark:text-gold-300 mb-2">
                          البريد الإلكتروني الإداري <span className="text-red-600 dark:text-red-400">*</span>
                        </label>
                        <div className="relative">
                          <div className="absolute right-2.5 top-1/2 -translate-y-1/2 h-8 w-8 rounded-lg bg-navy-100 dark:bg-navy-800 border border-navy-200 dark:border-navy-700 flex items-center justify-center">
                            <Mail className="h-4 w-4 text-navy-900 dark:text-gold-300" />
                          </div>
                          <input
                            type="email"
                            required
                            dir="ltr"
                            value={email}
                            onChange={(e) => setEmail(e.target.value)}
                            placeholder="name@alghad.edu"
                            className="w-full rounded-xl border border-slate-300 dark:border-navy-700 bg-white dark:bg-navy-900 pr-13 pl-4 py-3 text-sm text-left font-medium text-slate-900 dark:text-white placeholder:text-slate-500 dark:placeholder:text-slate-400 focus:border-gold-500 focus:ring-2 focus:ring-gold-500/20 focus:outline-none transition-all"
                          />
                        </div>
                      </div>

                      <div>
                        <div className="flex items-center justify-between mb-2">
                          <label className="block text-xs font-bold text-navy-900 dark:text-gold-300">
                            كلمة مرور الإدارة <span className="text-red-600 dark:text-red-400">*</span>
                          </label>
                          <button
                            type="button"
                            onClick={() => {
                              setError(null);
                              setInfoMessage(null);
                              setRecoveryEmail(email);
                              setScreen('forgot');
                            }}
                            className="text-xs font-bold text-navy-800 dark:text-gold-300 hover:underline"
                          >
                            استعادة كلمة المرور؟
                          </button>
                        </div>
                        <div className="relative">
                          <div className="absolute right-2.5 top-1/2 -translate-y-1/2 h-8 w-8 rounded-lg bg-amber-100 dark:bg-gold-500/20 border border-gold-500 dark:border-gold-400 flex items-center justify-center">
                            <Lock className="h-4 w-4 text-gold-600 dark:text-gold-300" />
                          </div>
                          <input
                            type={showPassword ? 'text' : 'password'}
                            required
                            dir="ltr"
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            placeholder="••••••••"
                            className="w-full rounded-xl border border-slate-300 dark:border-navy-700 bg-white dark:bg-navy-900 pr-13 pl-11 py-3 text-sm text-left text-slate-900 dark:text-white placeholder:text-slate-500 dark:placeholder:text-slate-400 focus:border-gold-500 focus:ring-2 focus:ring-gold-500/20 focus:outline-none transition-all"
                          />
                          <button
                            type="button"
                            onClick={() => setShowPassword((p) => !p)}
                            aria-label={showPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                            className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-600 dark:text-slate-300 hover:text-navy-900 dark:hover:text-gold-300"
                          >
                            {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                          </button>
                        </div>
                      </div>

                      {/* Gold-framed Note Box for Admin Approval Policy & 2-Account Limit */}
                      <div className="gold-note-box text-xs leading-relaxed space-y-1">
                        <span className="block font-bold text-navy-900 dark:text-gold-300">
                          ملاحظة الصلاحية الإدارية ({activeStaffCount} / {maxStaffAccounts}):
                        </span>
                        <p>
                          أول حساب هو <strong>الرئيس (صاحب جميع المسؤوليات)</strong>. وأي تسجيل دخول للإدارة يتطلب كلمة مرور (4 أحرف ورقمين) وموافقة الرئيس، وبحد أقصى <strong>حسابان اثنان فقط</strong>.
                        </p>
                      </div>

                      <button
                        type="submit"
                        disabled={loading}
                        className="w-full rounded-xl bg-gradient-to-l from-navy-900 via-navy-800 to-navy-900 hover:from-navy-800 hover:to-navy-700 dark:from-gold-500 dark:to-gold-400 text-white dark:text-navy-950 py-3.5 px-4 text-sm font-bold transition-all shadow-md shadow-navy-900/15 disabled:opacity-60 min-h-[50px]"
                      >
                        {loading ? 'جاري التحقق من موافقة الرئيس...' : 'تسجيل دخول الرئيس والإدارة'}
                      </button>

                      <div className="pt-2 border-t border-slate-200 dark:border-navy-800">
                        <button
                          type="button"
                          onClick={() => {
                            setError(null);
                            setInfoMessage(null);
                            setScreen('staff_request');
                          }}
                          className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-gold-600 dark:border-gold-400 bg-white dark:bg-navy-900 hover:bg-gold-100/70 dark:hover:bg-navy-800 text-navy-900 dark:text-gold-300 py-2.5 px-4 text-xs font-bold transition-colors"
                        >
                          <UserPlus className="h-4 w-4 text-gold-600 dark:text-gold-400" />
                          <span>
                            {staffLimitReached
                              ? `طلب اعتماد دخول إدارة (${activeStaffCount}/${maxStaffAccounts} مكتمل)`
                              : 'طلب موافقة الرئيس لتسجيل دخول إدارة جديدة'}
                          </span>
                        </button>
                      </div>
                    </>
                  )}
                </form>
              </div>

              <div className="mt-5 flex items-center gap-2 text-xs font-medium text-slate-600 dark:text-slate-300">
                <ShieldCheck className="h-4 w-4 text-gold-600 dark:text-gold-400 shrink-0" />
                <span>اتصال مشفر وحماية تلقائية للبيانات والخصوصية المدرسية</span>
              </div>
            </div>
          ) : screen === 'staff_request' ? (
            <div>
              <button
                type="button"
                onClick={() => {
                  setScreen('login');
                  setLoginMode('staff');
                  setError(null);
                }}
                className="mb-4 inline-flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-200 hover:text-navy-900 dark:hover:text-gold-300"
              >
                <ArrowRight className="h-4 w-4" />
                <span>العودة لتسجيل الدخول</span>
              </button>

              <h2 className="text-2xl font-bold text-navy-900 dark:text-white font-display">
                طلب موافقة الرئيس لدخول الإدارة
              </h2>
              <p className="mt-1 text-xs font-medium text-slate-600 dark:text-slate-300 leading-relaxed">
                قدّم بياناتك وسيتم إرسال الطلب مباشرة إلى الرئيس (صاحب جميع المسؤوليات) لمنح موافقة الدخول (بحد أقصى حسابان).
              </p>

              <div className="mt-4 gold-note-box text-xs leading-relaxed">
                {staffLimitReached ? (
                  <p>
                    <strong>تنبيه اكتمال المقاعد ({activeStaffCount} / {maxStaffAccounts}):</strong> تم الوصول إلى الحد الأقصى المسموح به وهو <strong>حسابان اثنان فقط للمدير والإدارة</strong>. لا يمكن تقديم طلبات جديدة إلا بعد تعطيل أو حذف الحساب الثاني من لوحة الرئيس.
                  </p>
                ) : (
                  <p>
                    <strong>ملاحظة هامة:</strong> تسجيل دخول الإدارة لا يتم إلا بموافقة الرئيس (أعلى رتبة وصاحب جميع المسؤوليات) داخل لوحة التحكم.
                  </p>
                )}
              </div>

              {error && (
                <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-red-300 bg-red-50 dark:bg-red-950/60 dark:border-red-800 p-3.5 text-xs font-semibold text-red-800 dark:text-red-200">
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              <form onSubmit={handleStaffRequestSubmit} className="mt-4 space-y-3.5">
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                    الاسم الكامل للمدير أو الإداري *
                  </label>
                  <div className="relative">
                    <User className="absolute right-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-navy-700 dark:text-gold-400" />
                    <input
                      type="text"
                      required
                      value={reqFullName}
                      onChange={(e) => setReqFullName(e.target.value)}
                      placeholder="مثال: أ. محمد عبدالله الشهري"
                      className="w-full rounded-xl border border-slate-300 dark:border-navy-700 bg-white dark:bg-navy-900 pr-10 pl-4 py-2.5 text-sm text-slate-900 dark:text-white focus:border-gold-500 focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                    البريد الإلكتروني الرسمي *
                  </label>
                  <div className="relative">
                    <Mail className="absolute right-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-navy-700 dark:text-gold-400" />
                    <input
                      type="email"
                      required
                      dir="ltr"
                      value={reqEmail}
                      onChange={(e) => setReqEmail(e.target.value)}
                      placeholder="director@alghad.edu"
                      className="w-full rounded-xl border border-slate-300 dark:border-navy-700 bg-white dark:bg-navy-900 pr-10 pl-4 py-2.5 text-sm text-left text-slate-900 dark:text-white focus:border-gold-500 focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                    رقم الجوال (اختياري)
                  </label>
                  <div className="relative">
                    <Phone className="absolute right-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-navy-700 dark:text-gold-400" />
                    <input
                      type="tel"
                      dir="ltr"
                      value={reqPhone}
                      onChange={(e) => setReqPhone(e.target.value)}
                      placeholder="050xxxxxxx"
                      className="w-full rounded-xl border border-slate-300 dark:border-navy-700 bg-white dark:bg-navy-900 pr-10 pl-4 py-2.5 text-sm text-left text-slate-900 dark:text-white focus:border-gold-500 focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                    كلمة المرور المقترحة (4 أحرف ورقمين بأي ترتيب) *
                  </label>
                  <div className="relative">
                    <Lock className="absolute right-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-gold-600 dark:text-gold-400" />
                    <input
                      type={showReqPassword ? 'text' : 'password'}
                      required
                      minLength={6}
                      maxLength={6}
                      dir="ltr"
                      value={reqPassword}
                      onChange={(e) => setReqPassword(e.target.value)}
                      placeholder="مثال: ab12cd أو 1a2bcd"
                      className="w-full rounded-xl border border-slate-300 dark:border-navy-700 bg-white dark:bg-navy-900 pr-10 pl-10 py-2.5 text-sm text-left text-slate-900 dark:text-white focus:border-gold-500 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowReqPassword((p) => !p)}
                      className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-600 dark:text-slate-300 hover:text-navy-900 dark:hover:text-gold-300"
                    >
                      {showReqPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loading || staffLimitReached}
                  className="w-full rounded-xl bg-gradient-to-l from-navy-900 to-navy-800 dark:from-gold-500 dark:to-gold-400 text-white dark:text-navy-950 py-3.5 text-sm font-bold shadow-md disabled:opacity-50 min-h-[46px]"
                >
                  {staffLimitReached
                    ? `اكتمل الحد الأقصى لحسابات المدير (${activeStaffCount}/${maxStaffAccounts})`
                    : loading
                      ? 'جاري إرسال الطلب...'
                      : 'إرسال الطلب لموافقة الرئيس'}
                </button>
              </form>
            </div>
          ) : screen === 'forgot' ? (
            <div>
              <button
                type="button"
                onClick={() => {
                  setScreen('login');
                  setError(null);
                }}
                className="mb-5 inline-flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-200 hover:text-navy-900 dark:hover:text-gold-300"
              >
                <ArrowRight className="h-4 w-4" />
                <span>العودة لتسجيل الدخول</span>
              </button>

              <h2 className="text-2xl font-bold text-navy-900 dark:text-white font-display">
                استعادة كلمة مرور الإدارة
              </h2>
              <div className="mt-3 gold-note-box text-xs leading-relaxed">
                أدخل بريدك الإلكتروني الإداري المسجل لإرسال رمز التحقق إلى الرئيس (صاحب جميع المسؤوليات) لاعتماد إعادة التعيين.
              </div>

              {error && (
                <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 dark:bg-red-950/40 dark:border-red-900/60 p-3.5 text-sm text-red-700 dark:text-red-300">
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              <form onSubmit={handleForgotSubmit} className="mt-5 space-y-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                    البريد الإلكتروني المسجل *
                  </label>
                  <input
                    type="email"
                    required
                    dir="ltr"
                    value={recoveryEmail}
                    onChange={(e) => setRecoveryEmail(e.target.value)}
                    placeholder="name@alghad.edu"
                    className="w-full rounded-xl border border-slate-300 dark:border-navy-700 bg-white dark:bg-navy-900 px-4 py-3 text-sm text-left text-slate-900 dark:text-white focus:border-gold-500 focus:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full rounded-xl bg-navy-900 dark:bg-gold-500 text-white dark:text-navy-950 py-3 text-sm font-bold min-h-[44px]"
                >
                  {loading ? 'جاري الإرسال...' : 'إرسال طلب استعادة كلمة المرور'}
                </button>
              </form>
            </div>
          ) : (
            <div>
              <button
                type="button"
                onClick={() => setScreen('login')}
                className="mb-5 inline-flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-200 hover:text-navy-900 dark:hover:text-gold-300"
              >
                <ArrowRight className="h-4 w-4" />
                <span>العودة لتسجيل الدخول</span>
              </button>

              <h2 className="text-2xl font-bold text-navy-900 dark:text-white font-display">
                تعيين كلمة المرور الجديدة
              </h2>
              {infoMessage && <div className="mt-3 gold-note-box text-xs leading-relaxed">{infoMessage}</div>}
              {error && (
                <div className="mt-3 rounded-xl border border-red-300 bg-red-50 dark:bg-red-950/60 dark:border-red-800 p-3.5 text-sm font-semibold text-red-800 dark:text-red-200">
                  {error}
                </div>
              )}

              <form onSubmit={handleResetSubmit} className="mt-5 space-y-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5">
                    رمز التحقق (6 أرقام من رئيس التطبيق) *
                  </label>
                  <div className="relative">
                    <KeyRound className="absolute right-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-gold-600 dark:text-gold-400" />
                    <input
                      type="text"
                      required
                      maxLength={6}
                      dir="ltr"
                      value={recoveryCode}
                      onChange={(e) => setRecoveryCode(e.target.value)}
                      placeholder="123456"
                      className="w-full rounded-xl border border-slate-300 dark:border-navy-700 bg-white dark:bg-navy-900 pr-10 pl-4 py-3 text-sm text-left font-mono tracking-widest text-slate-900 dark:text-white focus:border-gold-500 focus:outline-none"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5">
                    كلمة المرور الجديدة (4 أحرف ورقمين بأي ترتيب) *
                  </label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    maxLength={6}
                    dir="ltr"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="مثال: ab12cd أو 1a2bcd"
                    className="w-full rounded-xl border border-slate-300 dark:border-navy-700 bg-white dark:bg-navy-900 px-4 py-3 text-sm text-left text-slate-900 dark:text-white focus:border-gold-500 focus:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full rounded-xl bg-navy-900 dark:bg-gold-500 text-white dark:text-navy-950 py-3 text-sm font-bold min-h-[44px]"
                >
                  {loading ? 'جاري التحديث...' : 'حفظ كلمة المرور الجديدة'}
                </button>
              </form>
            </div>
          )}
        </div>

        <p className="text-xs font-medium text-slate-600 dark:text-slate-300 text-center lg:text-right">
          منصة الغد الأمثل · متوافقة مع Android و iOS وأجهزة الكمبيوتر
        </p>
      </div>

      {/* Left / Architectural Showcase Column */}
      <div className="hidden lg:flex lg:col-span-6 xl:col-span-7 relative overflow-hidden bg-navy-950 items-stretch">
        {!heroImgError ? (
          <img
            src="/src/assets/images/school_campus_hero_1797258472367.jpg"
            alt="حرم مدرسة الغد الأمثل"
            referrerPolicy="no-referrer"
            onError={() => setHeroImgError(true)}
            className="w-full h-full object-cover opacity-80"
          />
        ) : (
          <div className="w-full h-full bg-gradient-to-br from-navy-950 via-navy-900 to-navy-800" />
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-navy-950/95 via-navy-950/65 to-navy-950/30 flex flex-col justify-end p-12 text-white">
          <div className="max-w-xl">
            <p className="text-sm font-bold text-gold-300 mb-2">
              المرحلة المتوسطة · الأول متوسط · الثاني متوسط · الثالث متوسط
            </p>
            <h2 className="text-3xl xl:text-4xl font-bold leading-snug mb-4 font-display text-white">
              تواصل فوري وموثّق بين المدرسة وولي الأمر على مدار الساعة
            </h2>
            <div className="gold-note-box mb-6 bg-navy-950/90! border-gold-400! text-amber-50!">
              <p className="text-xs sm:text-sm leading-relaxed">
                <strong className="text-gold-300">نظام صلاحيات واضح ومحكم:</strong> يدخل ولي الأمر والطالب مباشرة بالاسم الثلاثي بدون كلمة مرور، بينما يتولى <strong>الرئيس (أول حساب)</strong> جميع الصلاحيات والمسؤوليات ولا تدخل الإدارة إلا بموافقته (بحد أقصى حسابان).
              </p>
            </div>
            <div className="grid grid-cols-3 gap-4 pt-6 border-t border-white/15 text-xs">
              <div>
                <span className="block font-bold text-gold-400 text-base">الغيابات والإجازات</span>
                <span className="text-slate-300">تحضير يومي ومرفقات طبية</span>
              </div>
              <div>
                <span className="block font-bold text-gold-400 text-base">السلوك والانضباط</span>
                <span className="text-slate-300">استدعاءات وقرارات موثقة</span>
              </div>
              <div>
                <span className="block font-bold text-gold-400 text-base">صلاحية الرئيس</span>
                <span className="text-slate-300">تحكم شامل وموافقة الإدارة</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
