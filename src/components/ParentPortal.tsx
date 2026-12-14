import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  BookOpen,
  CalendarCheck2,
  CalendarDays,
  Camera,
  CheckCheck,
  CheckCircle2,
  Clock,
  FileCheck2,
  FileText,
  Home,
  LogOut,
  Moon,
  Paperclip,
  Send,
  ShieldAlert,
  Sun,
  Upload,
  UserCheck,
  XCircle,
} from 'lucide-react';
import { apiRequest, fileToBase64, formatArabicDate, formatArabicDateTime, getAuthToken } from '../lib/api';
import {
  ATTENDANCE_STATUS_LABELS,
  BEHAVIOR_TYPE_LABELS,
  LEAVE_STATUS_LABELS,
  LEAVE_TYPE_LABELS,
  NOTIFICATION_TYPE_LABELS,
  type AttendanceRecord,
  type AttendanceStatus,
  type AttendanceSummary,
  type BehaviorActionType,
  type BehaviorRecord,
  type LeaveRequest,
  type LeaveStatus,
  type LeaveType,
  type NotificationItem,
  type StudentProfile,
  type UserAccount,
} from '../types';
import { BrandMark } from './BrandMark';
import { PWAInstallButton } from './PWAControls';
import { UserGuidePanel } from './UserGuidePanel';

interface ParentPortalProps {
  user: UserAccount;
  initialStudent: StudentProfile | null;
  isDark: boolean;
  onToggleTheme: () => void;
  onLogout: () => void;
}

type ParentTab = 'home' | 'leaves' | 'attendance' | 'behavior' | 'notifications' | 'guide';

export const ParentPortal: React.FC<ParentPortalProps> = ({
  user,
  initialStudent,
  isDark,
  onToggleTheme,
  onLogout,
}) => {
  const [activeTab, setActiveTab] = useState<ParentTab>('home');
  const [student, setStudent] = useState<StudentProfile | null>(initialStudent);
  const [leaves, setLeaves] = useState<LeaveRequest[]>([]);
  const [behaviors, setBehaviors] = useState<BehaviorRecord[]>([]);
  const [attendance, setAttendance] = useState<AttendanceRecord[]>([]);
  const [attendanceSummary, setAttendanceSummary] = useState<AttendanceSummary>({
    totalDays: 0,
    presentDays: 0,
    absentUnexcusedDays: 0,
    absentExcusedDays: 0,
    lateDays: 0,
    attendanceRate: 100,
  });
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState<string | null>(null);

  // Leave request form state
  const [leaveType, setLeaveType] = useState<LeaveType>('sick');
  const [reason, setReason] = useState('');
  const [startDate, setStartDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [endDate, setEndDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [submittingLeave, setSubmittingLeave] = useState(false);
  const [leaveError, setLeaveError] = useState<string | null>(null);
  const [leaveSuccess, setLeaveSuccess] = useState<string | null>(null);

  // Filters
  const [attendanceFilter, setAttendanceFilter] = useState<'all' | AttendanceStatus>('all');
  const [behaviorFilter, setBehaviorFilter] = useState<'all' | BehaviorActionType>('all');
  const [notifFilter, setNotifFilter] = useState<'all' | 'unread'>('all');
  const [selectedNotif, setSelectedNotif] = useState<NotificationItem | null>(null);
  const [notifPermission, setNotifPermission] = useState<NotificationPermission>(
    typeof window !== 'undefined' && 'Notification' in window ? Notification.permission : 'default'
  );

  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const attachmentInputRef = useRef<HTMLInputElement | null>(null);

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 4500);
  };

  const fetchDashboard = useCallback(async () => {
    try {
      const data = await apiRequest<{
        student: StudentProfile;
        leaves: LeaveRequest[];
        behaviors: BehaviorRecord[];
        attendance: AttendanceRecord[];
        attendanceSummary: AttendanceSummary;
        notifications: NotificationItem[];
        unreadCount: number;
      }>('/api/parent/dashboard');
      setStudent(data.student);
      setLeaves(data.leaves);
      setBehaviors(data.behaviors);
      setAttendance(data.attendance || []);
      if (data.attendanceSummary) setAttendanceSummary(data.attendanceSummary);
      setNotifications(data.notifications);
      setUnreadCount(data.unreadCount);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر تحديث البيانات.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchDashboard();
  }, [fetchDashboard]);

  // Real-time SSE notifications listener
  useEffect(() => {
    const token = getAuthToken();
    const url = token
      ? `/api/notifications/stream`
      : '/api/notifications/stream';
    const source = new EventSource(url, { withCredentials: true });

    source.addEventListener('notification', (event) => {
      try {
        const payload = JSON.parse((event as MessageEvent).data) as { title?: string; body?: string };
        if (payload.title) {
          showToast(`${payload.title}: ${payload.body || ''}`);
          if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
            new Notification(payload.title, {
              body: payload.body || '',
              icon: '/pwa-192x192.png',
            });
          }
        }
      } catch {
        // ignore parse errors
      }
      fetchDashboard();
    });

    source.addEventListener('leave_updated', () => fetchDashboard());
    source.addEventListener('behavior_updated', () => fetchDashboard());
    source.addEventListener('attendance_updated', () => fetchDashboard());

    return () => {
      source.close();
    };
  }, [fetchDashboard]);

  const handleEnableBrowserPush = async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    const result = await Notification.requestPermission();
    setNotifPermission(result);
    if (result === 'granted') {
      showToast('تم تفعيل الإشعارات الفورية بنجاح.');
    }
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const encoded = await fileToBase64(file);
      const res = await apiRequest<{ avatarUrl: string }>('/api/parent/profile/photo', {
        method: 'POST',
        body: JSON.stringify(encoded),
      });
      setStudent((prev) => (prev ? { ...prev, avatarUrl: res.avatarUrl } : prev));
      showToast('تم تحديث صورة الطالب بنجاح.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر رفع الصورة.');
    }
  };

  const handleLeaveSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLeaveError(null);
    setLeaveSuccess(null);

    if (reason.trim().length < 5) {
      setLeaveError('يرجى كتابة سبب الإجازة بوضوح (5 أحرف فأكثر).');
      return;
    }
    if (endDate < startDate) {
      setLeaveError('تاريخ نهاية الإجازة يجب أن يكون مساوياً لتاريخ البداية أو بعده.');
      return;
    }

    setSubmittingLeave(true);
    try {
      let attachmentPayload: { originalName: string; mimeType: string; base64Data: string } | undefined;
      if (selectedFile) {
        if (selectedFile.size > 5 * 1024 * 1024) {
          setLeaveError('حجم المرفق يجب أن لا يتجاوز 5 ميجابايت.');
          setSubmittingLeave(false);
          return;
        }
        attachmentPayload = await fileToBase64(selectedFile);
      }

      const res = await apiRequest<{ message: string }>('/api/parent/leaves', {
        method: 'POST',
        body: JSON.stringify({
          leaveType,
          reason: reason.trim(),
          startDate,
          endDate,
          attachment: attachmentPayload,
        }),
      });

      setLeaveSuccess(res.message);
      setReason('');
      setSelectedFile(null);
      if (attachmentInputRef.current) attachmentInputRef.current.value = '';
      await fetchDashboard();
    } catch (err) {
      setLeaveError(err instanceof Error ? err.message : 'تعذر إرسال طلب الإجازة.');
    } finally {
      setSubmittingLeave(false);
    }
  };

  const handleOpenNotification = async (item: NotificationItem) => {
    setSelectedNotif(item);
    if (!item.isRead) {
      await apiRequest(`/api/parent/notifications/${item.id}/read`, { method: 'PATCH' });
      setNotifications((prev) =>
        prev.map((n) => (n.id === item.id ? { ...n, isRead: true } : n))
      );
      setUnreadCount((c) => Math.max(0, c - 1));
    }
  };

  const handleMarkAllRead = async () => {
    await apiRequest('/api/parent/notifications/read-all', { method: 'PATCH' });
    setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
    setUnreadCount(0);
  };

  const renderStatusIndicator = (status: LeaveStatus) => {
    switch (status) {
      case 'approved':
        return (
          <span className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-700 dark:text-emerald-400">
            <CheckCircle2 className="h-4 w-4" />
            <span>{LEAVE_STATUS_LABELS[status]}</span>
          </span>
        );
      case 'review_required':
        return (
          <span className="inline-flex items-center gap-1.5 text-xs font-bold text-amber-700 dark:text-amber-400">
            <AlertTriangle className="h-4 w-4" />
            <span>{LEAVE_STATUS_LABELS[status]}</span>
          </span>
        );
      case 'rejected':
        return (
          <span className="inline-flex items-center gap-1.5 text-xs font-bold text-red-700 dark:text-red-400">
            <XCircle className="h-4 w-4" />
            <span>{LEAVE_STATUS_LABELS[status]}</span>
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center gap-1.5 text-xs font-bold text-navy-700 dark:text-sky-400">
            <Clock className="h-4 w-4" />
            <span>{LEAVE_STATUS_LABELS[status]}</span>
          </span>
        );
    }
  };

  const filteredAttendance =
    attendanceFilter === 'all' ? attendance : attendance.filter((a) => a.status === attendanceFilter);

  const filteredBehaviors =
    behaviorFilter === 'all' ? behaviors : behaviors.filter((b) => b.actionType === behaviorFilter);

  const filteredNotifications =
    notifFilter === 'all' ? notifications : notifications.filter((n) => !n.isRead);

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 pb-20 md:pb-0">
      {/* Toast Notification Banner */}
      {toast && (
        <div className="fixed top-4 left-4 right-4 md:right-auto md:left-6 md:w-96 z-50 rounded-2xl bg-navy-900 dark:bg-slate-800 text-white border border-gold-500/40 p-4 shadow-xl flex items-start gap-3">
          <Bell className="h-5 w-5 text-gold-400 shrink-0 mt-0.5" />
          <p className="text-xs leading-relaxed flex-1">{toast}</p>
        </div>
      )}

      {/* Top Navigation Bar (Desktop & Mobile <= 56px) */}
      <header className="sticky top-0 z-30 h-14 md:h-16 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 px-4 md:px-8 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <BrandMark size="sm" />
          <span className="font-bold text-base md:text-lg text-navy-900 dark:text-white whitespace-nowrap shrink-0">
            الغد الأمثل
          </span>
        </div>

        {/* Desktop Nav Links */}
        <nav className="hidden md:flex items-center gap-6 text-sm font-semibold text-slate-600 dark:text-slate-300">
          {(
            [
              ['home', 'الرئيسية'],
              ['leaves', 'طلب إجازة'],
              ['attendance', 'الغيابات والحضور'],
              ['behavior', 'سلوكيات الطالب'],
              ['notifications', `الإشعارات (${unreadCount})`],
              ['guide', 'دليل الاستخدام'],
            ] as Array<[ParentTab, string]>
          ).map(([tabId, label]) => (
            <button
              key={tabId}
              type="button"
              onClick={() => setActiveTab(tabId)}
              className={`py-2 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === tabId
                  ? 'border-navy-900 dark:border-gold-400 text-navy-900 dark:text-gold-400'
                  : 'border-transparent hover:text-navy-900 dark:hover:text-white'
              }`}
            >
              {label}
            </button>
          ))}
        </nav>

        {/* Actions Zone */}
        <div className="flex items-center gap-2 shrink-0">
          <PWAInstallButton />
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label="تبديل الوضع الليلي والنهاري"
            className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            {isDark ? <Sun className="h-4 w-4 text-gold-400" /> : <Moon className="h-4 w-4 text-navy-900" />}
          </button>
          <button
            type="button"
            onClick={onLogout}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap min-h-[40px]"
          >
            <LogOut className="h-4 w-4" />
            <span className="hidden sm:inline">خروج</span>
          </button>
        </div>
      </header>

      {/* Main Content Container */}
      <main className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-6 md:py-8">
        {loading ? (
          <div className="space-y-4">
            <div className="h-36 rounded-2xl bg-slate-200/70 dark:bg-slate-800/70 animate-pulse" />
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              {[1, 2, 3, 4].map((i) => (
                <div key={i} className="h-32 rounded-2xl bg-slate-200/70 dark:bg-slate-800/70 animate-pulse" />
              ))}
            </div>
          </div>
        ) : activeTab === 'home' ? (
          <div className="space-y-8">
            {/* Welcome Student Hero Card */}
            <section className="rounded-3xl bg-navy-900 text-white p-6 md:p-8 flex flex-col md:flex-row items-start md:items-center justify-between gap-6 border border-navy-800">
              <div className="flex items-center gap-4 sm:gap-5">
                <div className="relative shrink-0">
                  {student?.avatarUrl ? (
                    <img
                      src={student.avatarUrl}
                      alt={student.fullName}
                      referrerPolicy="no-referrer"
                      className="h-20 w-20 sm:h-24 sm:w-24 rounded-2xl object-cover border-2 border-gold-400/70 bg-white"
                    />
                  ) : (
                    <div className="h-20 w-20 sm:h-24 sm:w-24 rounded-2xl bg-navy-800 border-2 border-gold-400/50 flex items-center justify-center text-2xl font-bold text-gold-400">
                      {student?.fullName?.charAt(0) || 'ط'}
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={() => photoInputRef.current?.click()}
                    title="تحديث صورة الطالب الاختيارية"
                    className="absolute -bottom-2 -left-2 h-9 w-9 rounded-xl bg-gold-500 text-navy-950 flex items-center justify-center shadow-md hover:bg-gold-400 transition-colors"
                  >
                    <Camera className="h-4 w-4" />
                  </button>
                  <input
                    ref={photoInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={handlePhotoUpload}
                    className="hidden"
                  />
                </div>

                <div>
                  <p className="text-xs font-semibold text-gold-400">
                    مرحباً بكم في منصة الغد الأمثل · معاً نحو مستقبل تعليمي أفضل
                  </p>
                  <h1 className="mt-1 text-2xl sm:text-3xl font-bold leading-snug">
                    {student?.fullName || user.fullName}
                  </h1>
                  <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-slate-300">
                    <span>{student?.grade}</span>
                    <span aria-hidden="true">·</span>
                    <span>الشعبة {student?.section}</span>
                    <span aria-hidden="true">·</span>
                    <span>ولي الأمر: {user.fullName}</span>
                  </div>
                </div>
              </div>

              <div className="w-full md:w-auto flex flex-wrap sm:flex-nowrap items-center gap-3 pt-4 md:pt-0 border-t md:border-t-0 border-white/10">
                <div className="flex-1 md:flex-none rounded-2xl bg-white/10 px-4 py-3 text-center">
                  <span className="block text-xl font-bold tabular-nums text-gold-400">
                    {attendanceSummary.attendanceRate}%
                  </span>
                  <span className="text-xs text-slate-200 whitespace-nowrap">نسبة المواظبة</span>
                </div>
                <div className="flex-1 md:flex-none rounded-2xl bg-white/10 px-4 py-3 text-center">
                  <span className="block text-xl font-bold tabular-nums text-white">
                    {attendanceSummary.absentUnexcusedDays + attendanceSummary.absentExcusedDays}
                  </span>
                  <span className="text-xs text-slate-200 whitespace-nowrap">أيام الغياب</span>
                </div>
                <div className="flex-1 md:flex-none rounded-2xl bg-white/10 px-4 py-3 text-center">
                  <span className="block text-xl font-bold tabular-nums text-gold-400">{unreadCount}</span>
                  <span className="text-xs text-slate-200 whitespace-nowrap">إشعار غير مقروء</span>
                </div>
              </div>
            </section>

            {/* Primary Service Tiles (Large Luxury Rounded Squares) */}
            <section>
              <div className="mb-4 flex items-center justify-between">
                <h2 className="text-lg font-bold text-navy-900 dark:text-white">الخدمات الرئيسية</h2>
                <span className="text-xs font-medium text-slate-600 dark:text-slate-300">اختر الخدمة المطلوبة للمتابعة</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
                <button
                  type="button"
                  onClick={() => setActiveTab('leaves')}
                  className="group text-right rounded-2xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-6 hover:border-navy-900 dark:hover:border-gold-400 transition-colors min-h-[148px] flex flex-col justify-between"
                >
                  <div className="h-12 w-12 rounded-2xl bg-navy-900 text-gold-400 flex items-center justify-center group-hover:scale-105 transition-transform">
                    <FileCheck2 className="h-6 w-6" />
                  </div>
                  <div className="mt-4">
                    <h3 className="text-base font-bold text-navy-900 dark:text-white">طلب إجازة</h3>
                    <p className="mt-1 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                      تقديم طلب إجازة مرضية أو اضطرارية مع إرفاق التقارير الطبية
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab('attendance')}
                  className="group text-right rounded-2xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-6 hover:border-navy-900 dark:hover:border-gold-400 transition-colors min-h-[148px] flex flex-col justify-between"
                >
                  <div className="flex items-center justify-between w-full">
                    <div className="h-12 w-12 rounded-2xl bg-emerald-100 dark:bg-emerald-950/80 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700 flex items-center justify-center group-hover:scale-105 transition-transform">
                      <CalendarCheck2 className="h-6 w-6" />
                    </div>
                    {attendanceSummary.absentUnexcusedDays > 0 && (
                      <span className="text-xs font-bold text-red-700 dark:text-red-400 tabular-nums">
                        {attendanceSummary.absentUnexcusedDays} بدون عذر
                      </span>
                    )}
                  </div>
                  <div className="mt-4">
                    <h3 className="text-base font-bold text-navy-900 dark:text-white">الغيابات والحضور</h3>
                    <p className="mt-1 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                      متابعة الحضور اليومي، الغياب بعذر وبدون عذر، ونسبة المواظبة
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab('behavior')}
                  className="group text-right rounded-2xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-6 hover:border-navy-900 dark:hover:border-gold-400 transition-colors min-h-[148px] flex flex-col justify-between"
                >
                  <div className="h-12 w-12 rounded-2xl bg-amber-100 dark:bg-amber-950/80 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-700 flex items-center justify-center group-hover:scale-105 transition-transform">
                    <ShieldAlert className="h-6 w-6" />
                  </div>
                  <div className="mt-4">
                    <h3 className="text-base font-bold text-navy-900 dark:text-white">سلوكيات الطالب</h3>
                    <p className="mt-1 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                      استعراض الملاحظات السلوكية، الاستدعاءات، وقرارات الفصل
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab('notifications')}
                  className="group text-right rounded-2xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-6 hover:border-navy-900 dark:hover:border-gold-400 transition-colors min-h-[148px] flex flex-col justify-between"
                >
                  <div className="flex items-center justify-between w-full">
                    <div className="h-12 w-12 rounded-2xl bg-slate-100 dark:bg-slate-800 text-navy-900 dark:text-gold-300 flex items-center justify-center group-hover:scale-105 transition-transform">
                      <Bell className="h-6 w-6" />
                    </div>
                    {unreadCount > 0 && (
                      <span className="text-xs font-bold text-gold-600 dark:text-gold-300 tabular-nums">
                        {unreadCount} جديد
                      </span>
                    )}
                  </div>
                  <div className="mt-4">
                    <h3 className="text-base font-bold text-navy-900 dark:text-white">الإشعارات والرسائل</h3>
                    <p className="mt-1 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                      التنبيهات الفورية وإعلانات المدرسة وقرارات الإدارة
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab('guide')}
                  className="group text-right rounded-2xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-6 hover:border-navy-900 dark:hover:border-gold-400 transition-colors min-h-[148px] flex flex-col justify-between"
                >
                  <div className="h-12 w-12 rounded-2xl bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100 flex items-center justify-center group-hover:scale-105 transition-transform">
                    <BookOpen className="h-6 w-6" />
                  </div>
                  <div className="mt-4">
                    <h3 className="text-base font-bold text-navy-900 dark:text-white">دليل ولي الأمر</h3>
                    <p className="mt-1 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                      شرح خطوات التقديم ومتابعة الطلبات وتثبيت التطبيق على الجوال
                    </p>
                  </div>
                </button>
              </div>
            </section>

            {/* Two-Column Summary: Recent Notifications + Recent Leave Requests */}
            <section className="grid gap-6 lg:grid-cols-2">
              <div className="rounded-2xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-6">
                <div className="flex items-center justify-between mb-4">
                  <h2 className="text-base font-bold text-navy-900 dark:text-white">أحدث الإشعارات الواردة</h2>
                  <button
                    type="button"
                    onClick={() => setActiveTab('notifications')}
                    className="text-xs font-bold text-navy-800 dark:text-gold-300 hover:underline"
                  >
                    عرض الكل
                  </button>
                </div>

                {notifications.length === 0 ? (
                  <p className="py-8 text-center text-sm text-slate-600 dark:text-slate-300">لا توجد إشعارات مسجلة حتى الآن.</p>
                ) : (
                  <div className="divide-y divide-slate-200 dark:divide-slate-800">
                    {notifications.slice(0, 4).map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          handleOpenNotification(item);
                          setActiveTab('notifications');
                        }}
                        className="w-full text-right py-3.5 first:pt-0 last:pb-0 hover:bg-slate-50 dark:hover:bg-slate-800/50 rounded-lg px-2 -mx-2 transition-colors"
                      >
                        <div className="flex items-center justify-between gap-3">
                          <span className={`text-sm font-bold ${!item.isRead ? 'text-navy-900 dark:text-gold-300' : 'text-slate-800 dark:text-slate-100'}`}>
                            {item.title}
                          </span>
                          <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300 tabular-nums shrink-0">
                            {!item.isRead ? 'جديد · ' : ''}
                            {formatArabicDateTime(item.createdAt)}
                          </span>
                        </div>
                        <p className="mt-1 text-xs text-slate-600 dark:text-slate-300 line-clamp-2">
                          {item.body}
                        </p>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="rounded-2xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-6">
                <div className="flex items-center justify-between mb-4">
                  <h2 className="text-base font-bold text-navy-900 dark:text-white">حالة الطلبات الأخيرة</h2>
                  <button
                    type="button"
                    onClick={() => setActiveTab('leaves')}
                    className="text-xs font-bold text-navy-800 dark:text-gold-300 hover:underline"
                  >
                    سجل الإجازات
                  </button>
                </div>

                {leaves.length === 0 ? (
                  <div className="py-8 text-center">
                    <p className="text-sm text-slate-600 dark:text-slate-300 mb-3">لم يتم تقديم أي طلبات إجازة بعد.</p>
                    <button
                      type="button"
                      onClick={() => setActiveTab('leaves')}
                      className="rounded-xl bg-navy-900 dark:bg-gold-500 text-white dark:text-navy-950 px-4 py-2 text-xs font-bold"
                    >
                      تقديم أول طلب إجازة
                    </button>
                  </div>
                ) : (
                  <div className="divide-y divide-slate-200 dark:divide-slate-800">
                    {leaves.slice(0, 4).map((l) => (
                      <div key={l.id} className="py-3.5 first:pt-0 last:pb-0">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-bold text-slate-900 dark:text-white">
                            {LEAVE_TYPE_LABELS[l.leaveType]}
                          </span>
                          {renderStatusIndicator(l.status)}
                        </div>
                        <div className="mt-1 flex items-center gap-2 text-xs font-medium text-slate-600 dark:text-slate-300 tabular-nums">
                          <span>من {formatArabicDate(l.startDate)}</span>
                          <span aria-hidden="true">·</span>
                          <span>إلى {formatArabicDate(l.endDate)}</span>
                        </div>
                        {l.adminNote && (
                          <div className="mt-2 gold-note-box text-xs">
                            <strong>ملاحظة الإدارة:</strong> {l.adminNote}
                          </div>
                        )}
                        {l.status === 'rejected' && l.rejectionReason && (
                          <div className="mt-2 gold-note-box text-xs text-red-800 dark:text-red-200">
                            <strong>سبب الرفض:</strong> {l.rejectionReason}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </section>
          </div>
        ) : activeTab === 'leaves' ? (
          <div className="grid gap-8 lg:grid-cols-12">
            {/* Leave Request Form */}
            <section className="lg:col-span-5 rounded-2xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-6">
              <h1 className="text-xl font-bold text-navy-900 dark:text-white">تقديم طلب إجازة</h1>
              <p className="mt-1 text-xs font-medium text-slate-600 dark:text-slate-300">
                يصل الطلب فور إرساله إلى لوحة تحكم إدارة المدرسة للمراجعة والاعتماد
              </p>

              {leaveError && (
                <div className="mt-4 rounded-xl border border-red-300 bg-red-50 dark:bg-red-950/60 dark:border-red-800 p-3 text-xs font-semibold text-red-800 dark:text-red-200">
                  {leaveError}
                </div>
              )}
              {leaveSuccess && (
                <div className="mt-4 rounded-xl border border-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 dark:border-emerald-800 p-3 text-xs font-semibold text-emerald-800 dark:text-emerald-200">
                  {leaveSuccess}
                </div>
              )}

              <form onSubmit={handleLeaveSubmit} className="mt-5 space-y-4">
                <div>
                  <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1.5">
                    1. اسم الطالب الثلاثي
                  </label>
                  <input
                    type="text"
                    readOnly
                    value={student?.fullName || ''}
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-600 bg-slate-100 dark:bg-slate-800 px-4 py-2.5 text-sm font-semibold text-slate-900 dark:text-slate-100"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1.5">
                    2. نوع الإجازة *
                  </label>
                  <select
                    value={leaveType}
                    onChange={(e) => setLeaveType(e.target.value as LeaveType)}
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-950 px-4 py-2.5 text-sm text-slate-900 dark:text-white focus:border-gold-500 focus:outline-none"
                  >
                    <option value="sick">إجازة مرضية</option>
                    <option value="emergency">إجازة اضطرارية</option>
                    <option value="family">إجازة عائلية</option>
                    <option value="other">إجازة لأسباب أخرى</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1.5">
                    3. سبب الإجازة *
                  </label>
                  <textarea
                    required
                    rows={4}
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    placeholder="اكتب تفاصيل سبب طلب الإجازة بوضوح..."
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-950 px-4 py-3 text-sm text-slate-900 dark:text-white placeholder:text-slate-500 dark:placeholder:text-slate-400 focus:border-gold-500 focus:outline-none"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1.5">
                      4. تاريخ بداية الإجازة *
                    </label>
                    <input
                      type="date"
                      required
                      value={startDate}
                      onChange={(e) => setStartDate(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-950 px-3 py-2.5 text-sm text-slate-900 dark:text-white tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1.5">
                      5. تاريخ نهاية الإجازة *
                    </label>
                    <input
                      type="date"
                      required
                      value={endDate}
                      onChange={(e) => setEndDate(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-950 px-3 py-2.5 text-sm text-slate-900 dark:text-white tabular-nums"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1.5">
                    6. إرفاق صورة التقرير الطبي أو المستندات (اختياري)
                  </label>
                  <label className="flex items-center justify-center gap-2 rounded-xl border border-dashed border-slate-400 dark:border-slate-600 bg-slate-50 dark:bg-slate-950 px-4 py-4 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer hover:border-navy-900 dark:hover:border-gold-400 transition-colors">
                    <Upload className="h-4 w-4 text-gold-600 dark:text-gold-400" />
                    <span>
                      {selectedFile ? selectedFile.name : 'اختر صورة (JPG, PNG) أو ملف PDF بحد أقصى 5MB'}
                    </span>
                    <input
                      ref={attachmentInputRef}
                      type="file"
                      accept="image/jpeg,image/png,image/webp,application/pdf"
                      onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
                      className="hidden"
                    />
                  </label>
                </div>

                <button
                  type="submit"
                  disabled={submittingLeave}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-navy-900 hover:bg-navy-800 dark:bg-gold-500 dark:hover:bg-gold-400 text-white dark:text-navy-950 py-3 px-4 text-sm font-bold transition-colors min-h-[48px] disabled:opacity-60"
                >
                  <Send className="h-4 w-4" />
                  <span>{submittingLeave ? 'جاري إرسال الطلب...' : 'إرسال طلب الإجازة'}</span>
                </button>
              </form>
            </section>

            {/* Student Leave Archive */}
            <section className="lg:col-span-7 rounded-2xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-6">
              <div className="flex items-center justify-between mb-5">
                <div>
                  <h2 className="text-lg font-bold text-navy-900 dark:text-white">سجل طلبات الإجازة السابقة</h2>
                  <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
                    متابعة فورية لحالة كل طلب وقرار إدارة المدرسة
                  </p>
                </div>
                <span className="text-xs font-bold text-slate-600 dark:text-slate-300 tabular-nums">
                  {leaves.length} طلب
                </span>
              </div>

              {leaves.length === 0 ? (
                <div className="py-12 text-center text-sm text-slate-600 dark:text-slate-300">
                  لا توجد طلبات إجازة مسجلة للطالب حتى الآن.
                </div>
              ) : (
                <div className="space-y-4">
                  {leaves.map((item) => (
                    <article
                      key={item.id}
                      className="rounded-xl border border-slate-300 dark:border-slate-700 p-4 space-y-2.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 text-sm font-bold text-navy-900 dark:text-white">
                          <span>{LEAVE_TYPE_LABELS[item.leaveType]}</span>
                          <span className="text-slate-500 dark:text-slate-400 font-normal">·</span>
                          <span className="text-xs font-semibold text-slate-600 dark:text-slate-300 tabular-nums">
                            #{item.id}
                          </span>
                        </div>
                        {renderStatusIndicator(item.status)}
                      </div>

                      <div className="gold-note-box text-sm leading-relaxed">
                        <strong className="block text-xs mb-1">سبب الطلب والملاحظة:</strong>
                        {item.reason}
                      </div>

                      <div className="flex flex-wrap items-center gap-3 text-xs font-medium text-slate-600 dark:text-slate-300 tabular-nums">
                        <span className="inline-flex items-center gap-1">
                          <CalendarDays className="h-3.5 w-3.5" />
                          من {formatArabicDate(item.startDate)} إلى {formatArabicDate(item.endDate)}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>تاريخ التقديم: {formatArabicDateTime(item.createdAt)}</span>
                      </div>

                      {item.attachmentId && (
                        <div className="pt-1">
                          <a
                            href={`/api/attachments/${item.attachmentId}`}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1.5 text-xs font-bold text-navy-800 dark:text-gold-300 hover:underline"
                          >
                            <Paperclip className="h-3.5 w-3.5" />
                            <span>عرض المرفق ({item.attachmentName || 'تقرير طبي'})</span>
                          </a>
                        </div>
                      )}

                      {item.adminNote && (
                        <div className="gold-note-box text-xs">
                          <strong>ملاحظة الإدارة:</strong> {item.adminNote}
                        </div>
                      )}

                      {item.status === 'rejected' && item.rejectionReason && (
                        <div className="gold-note-box text-xs text-red-800 dark:text-red-200">
                          <strong>سبب الرفض:</strong> {item.rejectionReason}
                        </div>
                      )}
                    </article>
                  ))}
                </div>
              )}
            </section>
          </div>
        ) : activeTab === 'attendance' ? (
          <div className="space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h1 className="text-xl font-bold text-navy-900 dark:text-white">سجل الغيابات والحضور اليومي</h1>
                <p className="mt-1 text-xs font-medium text-slate-600 dark:text-slate-300">
                  متابعة دقيقة لأيام الحضور والغياب بعذر أو بدون عذر وحالات التأخر الصباحي
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-1 rounded-xl bg-slate-200 dark:bg-slate-800 p-1">
                {(
                  [
                    ['all', 'الكل'],
                    ['absent_unexcused', 'غياب بدون عذر'],
                    ['absent_excused', 'غياب بعذر'],
                    ['late', 'تأخر صباحي'],
                    ['present', 'حاضر'],
                  ] as Array<['all' | AttendanceStatus, string]>
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setAttendanceFilter(key)}
                    className={`rounded-lg px-3 py-2 text-xs font-bold transition-colors whitespace-nowrap ${
                      attendanceFilter === key
                        ? 'bg-white dark:bg-slate-900 text-navy-900 dark:text-gold-300 shadow-sm'
                        : 'text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {/* Attendance Summary KPI Row */}
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
              <div className="rounded-2xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-4">
                <span className="block text-xs font-medium text-slate-600 dark:text-slate-300">نسبة المواظبة</span>
                <span className="mt-1 block text-2xl font-bold tabular-nums text-navy-900 dark:text-gold-300">
                  {attendanceSummary.attendanceRate}%
                </span>
              </div>
              <div className="rounded-2xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-4">
                <span className="block text-xs font-medium text-slate-600 dark:text-slate-300">أيام الحضور</span>
                <span className="mt-1 block text-2xl font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                  {attendanceSummary.presentDays}
                </span>
              </div>
              <div className="rounded-2xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-4">
                <span className="block text-xs font-medium text-slate-600 dark:text-slate-300">غياب بدون عذر</span>
                <span className="mt-1 block text-2xl font-bold tabular-nums text-red-700 dark:text-red-400">
                  {attendanceSummary.absentUnexcusedDays}
                </span>
              </div>
              <div className="rounded-2xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-4">
                <span className="block text-xs font-medium text-slate-600 dark:text-slate-300">غياب بعذر</span>
                <span className="mt-1 block text-2xl font-bold tabular-nums text-sky-700 dark:text-sky-300">
                  {attendanceSummary.absentExcusedDays}
                </span>
              </div>
              <div className="rounded-2xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-4 col-span-2 sm:col-span-1">
                <span className="block text-xs font-medium text-slate-600 dark:text-slate-300">تأخر صباحي</span>
                <span className="mt-1 block text-2xl font-bold tabular-nums text-amber-700 dark:text-amber-300">
                  {attendanceSummary.lateDays}
                </span>
              </div>
            </div>

            {attendanceSummary.absentUnexcusedDays >= 3 && (
              <div className="gold-note-box p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="text-xs leading-relaxed">
                  <strong>ملاحظة المواظبة المدرسية:</strong> بلغ عدد أيام الغياب بدون عذر للطالب{' '}
                  <strong className="tabular-nums">{attendanceSummary.absentUnexcusedDays}</strong> أيام. يرجى تبرير الغياب بتقديم طلب إجازة أو مراجعة إدارة المدرسة.
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab('leaves')}
                  className="shrink-0 rounded-xl bg-navy-900 hover:bg-navy-800 dark:bg-gold-500 text-white dark:text-navy-950 px-3.5 py-2 text-xs font-bold"
                >
                  تقديم طلب إجازة للتبرير
                </button>
              </div>
            )}

            {filteredAttendance.length === 0 ? (
              <div className="rounded-2xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-12 text-center text-sm font-medium text-slate-600 dark:text-slate-300">
                لا توجد سجلات حضور أو غياب في هذا التصنيف.
              </div>
            ) : (
              <div className="rounded-2xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 divide-y divide-slate-200 dark:divide-slate-800">
                {filteredAttendance.map((rec) => (
                  <div
                    key={rec.id}
                    className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="space-y-2 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`text-sm font-bold ${
                            rec.status === 'absent_unexcused'
                              ? 'text-red-700 dark:text-red-400'
                              : rec.status === 'absent_excused'
                                ? 'text-sky-700 dark:text-sky-300'
                                : rec.status === 'late'
                                  ? 'text-amber-700 dark:text-amber-300'
                                  : 'text-emerald-700 dark:text-emerald-400'
                          }`}
                        >
                          {ATTENDANCE_STATUS_LABELS[rec.status]}
                        </span>
                        <span className="text-slate-500 dark:text-slate-400">·</span>
                        <span className="text-xs font-bold text-slate-800 dark:text-slate-200 tabular-nums">
                          {formatArabicDate(rec.attendanceDate)}
                        </span>
                        {rec.leaveRequestId && (
                          <>
                            <span className="text-slate-500 dark:text-slate-400">·</span>
                            <span className="text-xs font-medium text-slate-600 dark:text-slate-300">مرتبط بطلب إجازة #{rec.leaveRequestId}</span>
                          </>
                        )}
                      </div>
                      {rec.notes && (
                        <div className="gold-note-box text-xs">
                          <strong>ملاحظة الإدارة:</strong> {rec.notes}
                        </div>
                      )}
                      <p className="text-[11px] font-medium text-slate-600 dark:text-slate-300">سُجّل بواسطة: {rec.recordedByName}</p>
                    </div>

                    {rec.status === 'absent_unexcused' && (
                      <button
                        type="button"
                        onClick={() => {
                          setStartDate(rec.attendanceDate);
                          setEndDate(rec.attendanceDate);
                          setActiveTab('leaves');
                        }}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-navy-900 dark:bg-gold-500 text-white dark:text-navy-950 px-3.5 py-2 text-xs font-bold shrink-0 min-h-[40px]"
                      >
                        <FileCheck2 className="h-4 w-4" />
                        <span>تبرير الغياب بطلب إجازة</span>
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : activeTab === 'behavior' ? (
          <div className="space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h1 className="text-xl font-bold text-navy-900 dark:text-white">سلوكيات الطالب والإجراءات الإدارية</h1>
                <p className="mt-1 text-xs font-medium text-slate-600 dark:text-slate-300">
                  سجل موثق للاستدعاءات والملاحظات السلوكية وقرارات الفصل (للاطلاع فقط ولا يمكن تعديله)
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-1 rounded-xl bg-slate-200 dark:bg-slate-800 p-1">
                {(
                  [
                    ['all', 'الكل'],
                    ['parent_summons', 'استدعاء ولي أمر'],
                    ['suspension', 'قرارات الفصل'],
                    ['misconduct', 'سوء السلوك'],
                  ] as Array<['all' | BehaviorActionType, string]>
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setBehaviorFilter(key)}
                    className={`rounded-lg px-3 py-2 text-xs font-bold transition-colors whitespace-nowrap ${
                      behaviorFilter === key
                        ? 'bg-white dark:bg-slate-900 text-navy-900 dark:text-gold-300 shadow-sm'
                        : 'text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {filteredBehaviors.length === 0 ? (
              <div className="rounded-2xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-12 text-center">
                <UserCheck className="h-10 w-10 text-emerald-700 dark:text-emerald-400 mx-auto mb-3" />
                <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                  لا توجد ملاحظات أو إجراءات سلوكية مسجلة في هذا التصنيف.
                </p>
              </div>
            ) : (
              <div className="grid gap-4 md:grid-cols-2">
                {filteredBehaviors.map((rec) => (
                  <article
                    key={rec.id}
                    className="rounded-2xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-6 space-y-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`text-sm font-bold ${
                          rec.actionType === 'suspension'
                            ? 'text-red-700 dark:text-red-400'
                            : rec.actionType === 'parent_summons'
                              ? 'text-amber-700 dark:text-amber-300'
                              : 'text-navy-900 dark:text-gold-300'
                        }`}
                      >
                        {BEHAVIOR_TYPE_LABELS[rec.actionType]}
                      </span>
                      <span className="text-xs font-semibold text-slate-600 dark:text-slate-300 tabular-nums">
                        {formatArabicDate(rec.recordedDate)}
                      </span>
                    </div>

                    <div className="text-xs text-slate-600 dark:text-slate-300">
                      <span>الطالب: </span>
                      <strong className="text-slate-900 dark:text-white">{rec.studentName}</strong>
                      <span aria-hidden="true"> · </span>
                      <span>سُجّل بواسطة: {rec.staffName}</span>
                    </div>

                    <div className="gold-note-box text-sm leading-relaxed">
                      <strong>الملاحظة والتفاصيل: </strong>
                      {rec.reason}
                    </div>

                    {rec.actionType === 'suspension' && (
                      <div className="rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-300 dark:border-red-800 p-3.5 text-xs text-red-900 dark:text-red-200 space-y-1 tabular-nums">
                        <div>
                          <strong>مدة الفصل:</strong> {rec.suspensionDays} أيام
                        </div>
                        <div>
                          <strong>الفترة:</strong> من {formatArabicDate(rec.suspensionStart)} إلى {formatArabicDate(rec.suspensionEnd)}
                        </div>
                      </div>
                    )}

                    {rec.adminInstructions && (
                      <div className="gold-note-box text-xs leading-relaxed">
                        <strong>تعليمات وملاحظات الإدارة: </strong>
                        {rec.adminInstructions}
                      </div>
                    )}
                  </article>
                ))}
              </div>
            )}
          </div>
        ) : activeTab === 'notifications' ? (
          <div className="space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h1 className="text-xl font-bold text-navy-900 dark:text-white">مركز الإشعارات والرسائل</h1>
                <p className="mt-1 text-xs font-medium text-slate-600 dark:text-slate-300">
                  سجل جميع التنبيهات والإعلانات الصادرة من إدارة المدرسة مع وقت وتاريخ كل رسالة
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {notifPermission !== 'granted' && typeof window !== 'undefined' && 'Notification' in window && (
                  <button
                    type="button"
                    onClick={handleEnableBrowserPush}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-gold-500 text-navy-950 px-3.5 py-2 text-xs font-bold hover:bg-gold-400 min-h-[40px]"
                  >
                    <Bell className="h-4 w-4" />
                    <span>تفعيل الإشعارات الفورية</span>
                  </button>
                )}
                {unreadCount > 0 && (
                  <button
                    type="button"
                    onClick={handleMarkAllRead}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-600 px-3.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 min-h-[40px]"
                  >
                    <CheckCheck className="h-4 w-4" />
                    <span>تحديد الكل كمقروء</span>
                  </button>
                )}
              </div>
            </div>

            <div className="inline-flex items-center gap-1 rounded-xl bg-slate-200 dark:bg-slate-800 p-1">
              <button
                type="button"
                onClick={() => setNotifFilter('all')}
                className={`rounded-lg px-4 py-2 text-xs font-bold ${
                  notifFilter === 'all'
                    ? 'bg-white dark:bg-slate-900 text-navy-900 dark:text-gold-300 shadow-sm'
                    : 'text-slate-700 dark:text-slate-200'
                }`}
              >
                جميع الإشعارات ({notifications.length})
              </button>
              <button
                type="button"
                onClick={() => setNotifFilter('unread')}
                className={`rounded-lg px-4 py-2 text-xs font-bold ${
                  notifFilter === 'unread'
                    ? 'bg-white dark:bg-slate-900 text-navy-900 dark:text-gold-300 shadow-sm'
                    : 'text-slate-700 dark:text-slate-200'
                }`}
              >
                الجديدة غير المقروءة ({unreadCount})
              </button>
            </div>

            <div className="grid gap-6 lg:grid-cols-12">
              <div className="lg:col-span-7 rounded-2xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 divide-y divide-slate-200 dark:divide-slate-800">
                {filteredNotifications.length === 0 ? (
                  <p className="p-10 text-center text-sm font-medium text-slate-600 dark:text-slate-300">لا توجد إشعارات في هذا التصنيف.</p>
                ) : (
                  filteredNotifications.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleOpenNotification(item)}
                      className={`w-full text-right p-4 transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/50 ${
                        selectedNotif?.id === item.id ? 'bg-slate-100 dark:bg-slate-800/70' : ''
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className={`text-sm font-bold ${!item.isRead ? 'text-navy-900 dark:text-gold-300' : 'text-slate-800 dark:text-slate-100'}`}>
                          {item.title}
                        </span>
                        <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 tabular-nums shrink-0">
                          {!item.isRead ? 'غير مقروء · ' : 'مقروء · '}
                          {formatArabicDateTime(item.createdAt)}
                        </span>
                      </div>
                      <p className="mt-1.5 text-xs text-slate-600 dark:text-slate-300 line-clamp-2 leading-relaxed">
                        {item.body}
                      </p>
                    </button>
                  ))
                )}
              </div>

              <div className="lg:col-span-5 rounded-2xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-6 h-fit">
                {selectedNotif ? (
                  <div className="space-y-4">
                    <div className="text-xs font-medium text-slate-600 dark:text-slate-300 flex items-center justify-between">
                      <span>{NOTIFICATION_TYPE_LABELS[selectedNotif.type] || 'إشعار مدرسي'}</span>
                      <span className="tabular-nums">{formatArabicDateTime(selectedNotif.createdAt)}</span>
                    </div>
                    <h2 className="text-lg font-bold text-navy-900 dark:text-white">{selectedNotif.title}</h2>
                    <div className="gold-note-box text-sm leading-relaxed whitespace-pre-line">
                      {selectedNotif.body}
                    </div>
                    {(selectedNotif.targetSection === 'leaves' ||
                      selectedNotif.targetSection === 'behavior' ||
                      selectedNotif.targetSection === 'attendance') && (
                      <button
                        type="button"
                        onClick={() =>
                          setActiveTab(
                            selectedNotif.targetSection === 'leaves'
                              ? 'leaves'
                              : selectedNotif.targetSection === 'attendance'
                                ? 'attendance'
                                : 'behavior'
                          )
                        }
                        className="inline-flex items-center gap-2 rounded-xl bg-navy-900 dark:bg-gold-500 text-white dark:text-navy-950 px-4 py-2.5 text-xs font-bold"
                      >
                        <FileText className="h-4 w-4" />
                        <span>
                          {selectedNotif.targetSection === 'leaves'
                            ? 'الانتقال مباشرة إلى طلبات الإجازة'
                            : selectedNotif.targetSection === 'attendance'
                              ? 'الانتقال مباشرة إلى سجل الغيابات'
                              : 'الانتقال مباشرة إلى سلوكيات الطالب'}
                        </span>
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="py-12 text-center text-xs font-medium text-slate-600 dark:text-slate-300">
                    اختر أي إشعار من القائمة لعرض تفاصيله الكاملة والانتقال إلى القسم المرتبط به.
                  </div>
                )}
              </div>
            </div>
          </div>
        ) : (
          <UserGuidePanel audience="parent" />
        )}
      </main>

      {/* Mobile Fixed Bottom Thumb-Zone Tab Bar (<= 64px) */}
      <nav className="md:hidden fixed bottom-0 left-0 right-0 z-40 h-16 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 grid grid-cols-5 items-center px-1">
        {(
          [
            ['home', 'الرئيسية', Home],
            ['leaves', 'الإجازات', FileCheck2],
            ['attendance', 'الغيابات', CalendarCheck2],
            ['behavior', 'السلوكيات', ShieldAlert],
            ['notifications', 'الإشعارات', Bell],
          ] as Array<[ParentTab, string, React.ElementType]>
        ).map(([tabId, label, Icon]) => {
          const active = activeTab === tabId;
          return (
            <button
              key={tabId}
              type="button"
              onClick={() => setActiveTab(tabId)}
              className={`flex flex-col items-center justify-center min-h-[44px] rounded-xl transition-colors ${
                active ? 'text-navy-900 dark:text-gold-400 font-bold' : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              <div className="relative">
                <Icon className="h-5 w-5" />
                {tabId === 'notifications' && unreadCount > 0 && (
                  <span className="absolute -top-1.5 -left-2.5 rounded-full bg-gold-500 px-1.5 text-[10px] font-bold text-navy-950 tabular-nums">
                    {unreadCount}
                  </span>
                )}
              </div>
              <span className="mt-1 text-[10px] whitespace-nowrap">{label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
};
