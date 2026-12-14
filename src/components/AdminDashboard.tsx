import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  Bell,
  BookOpen,
  CalendarCheck2,
  CheckCircle2,
  Database,
  Download,
  Edit3,
  FileCheck2,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Megaphone,
  Menu,
  Moon,
  Paperclip,
  Plus,
  Printer,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sun,
  Trash2,
  Unlock,
  UserPlus,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import {
  apiRequest,
  formatArabicDate,
  formatArabicDateTime,
  getAuthToken,
  isValidSchoolPassword,
  PASSWORD_POLICY_MESSAGE,
} from '../lib/api';
import {
  APPROVAL_STATUS_LABELS,
  ATTENDANCE_STATUS_LABELS,
  BEHAVIOR_TYPE_LABELS,
  LEAVE_STATUS_LABELS,
  LEAVE_TYPE_LABELS,
  ROLE_LABELS,
  SCHOOL_GRADES,
  SCHOOL_SECTIONS,
  type AdminOverviewStats,
  type AttendanceRecord,
  type AttendanceStatus,
  type AuditLogItem,
  type BehaviorActionType,
  type BehaviorRecord,
  type LeaveRequest,
  type LeaveStatus,
  type NotificationItem,
  type PasswordResetItem,
  type StudentProfile,
  type UserAccount,
  type UserRole,
} from '../types';
import { BrandMark } from './BrandMark';
import { PWAInstallButton } from './PWAControls';
import { UserGuidePanel } from './UserGuidePanel';

interface AdminDashboardProps {
  user: UserAccount;
  isDark: boolean;
  onToggleTheme: () => void;
  onLogout: () => void;
}

type AdminTab =
  | 'overview'
  | 'attendance'
  | 'leaves'
  | 'behaviors'
  | 'accounts'
  | 'staff'
  | 'notifications'
  | 'archive'
  | 'guide';

interface RollCallRow {
  id: number;
  fullName: string;
  grade: string;
  section: string;
  todayAttendanceId?: number | null;
  todayStatus: AttendanceStatus | null;
  todayNotes: string | null;
  excuseSource: string | null;
  totalUnexcused: number;
  totalExcused: number;
  totalLate: number;
}

type AttendanceBoxTab =
  | 'pending'
  | 'absent_unexcused'
  | 'absent_excused'
  | 'late'
  | 'present'
  | 'history';

export const AdminDashboard: React.FC<AdminDashboardProps> = ({
  user,
  isDark,
  onToggleTheme,
  onLogout,
}) => {
  const [activeTab, setActiveTab] = useState<AdminTab>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [stats, setStats] = useState<AdminOverviewStats>({
    totalStudents: 0,
    totalAccounts: 0,
    pendingLeaves: 0,
    approvedLeaves: 0,
    reviewRequiredLeaves: 0,
    totalSummons: 0,
    totalMisconducts: 0,
    totalSuspensions: 0,
    todayAbsences: 0,
    totalUnexcusedAbsences: 0,
  });
  const [adminNotifs, setAdminNotifs] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [students, setStudents] = useState<StudentProfile[]>([]);
  const [leaves, setLeaves] = useState<LeaveRequest[]>([]);
  const [behaviors, setBehaviors] = useState<BehaviorRecord[]>([]);
  const [staffList, setStaffList] = useState<UserAccount[]>([]);
  const [activeStaffCount, setActiveStaffCount] = useState<number>(2);
  const [maxStaffAccounts, setMaxStaffAccounts] = useState<number>(2);
  const [confirmDeleteStaffId, setConfirmDeleteStaffId] = useState<number | null>(null);
  const [confirmDeleteAccountUserId, setConfirmDeleteAccountUserId] = useState<number | null>(null);
  const [confirmDeleteLeaveId, setConfirmDeleteLeaveId] = useState<number | null>(null);
  const [confirmDeleteBehaviorId, setConfirmDeleteBehaviorId] = useState<number | null>(null);
  const [confirmDeleteAttendanceId, setConfirmDeleteAttendanceId] = useState<number | null>(null);
  const [passwordResets, setPasswordResets] = useState<PasswordResetItem[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogItem[]>([]);

  // Attendance state
  const [attendanceDate, setAttendanceDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [attendanceBoxTab, setAttendanceBoxTab] = useState<AttendanceBoxTab>('pending');
  const [attendanceStatusFilter, setAttendanceStatusFilter] = useState<'all' | AttendanceStatus>('all');
  const [attendanceGradeFilter, setAttendanceGradeFilter] = useState<string>('all');
  const [attendanceSectionFilter, setAttendanceSectionFilter] = useState<string>('all');
  const [accountGradeFilter, setAccountGradeFilter] = useState<string>('all');
  const [accountSectionFilter, setAccountSectionFilter] = useState<string>('all');
  const [rollCall, setRollCall] = useState<RollCallRow[]>([]);
  const [attendanceLogs, setAttendanceLogs] = useState<AttendanceRecord[]>([]);
  const [draftAttendance, setDraftAttendance] = useState<
    Record<number, { status: AttendanceStatus; notes: string }>
  >({});
  const [markingStudentId, setMarkingStudentId] = useState<number | null>(null);
  const [savingAttendance, setSavingAttendance] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [leaveFilter, setLeaveFilter] = useState<'all' | LeaveStatus>('all');
  const [toast, setToast] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  // Leave decision modal state
  const [decisionTarget, setDecisionTarget] = useState<{
    leave: LeaveRequest;
    decision: 'approved' | 'review_required' | 'rejected';
  } | null>(null);
  const [decisionNote, setDecisionNote] = useState('');
  const [rejectionReason, setRejectionReason] = useState('');

  // Behavior form state
  const [behStudentId, setBehStudentId] = useState<number>(0);
  const [behType, setBehType] = useState<BehaviorActionType>('parent_summons');
  const [behReason, setBehReason] = useState('');
  const [behSuspDays, setBehSuspDays] = useState(1);
  const [behSuspStart, setBehSuspStart] = useState(() => new Date().toISOString().slice(0, 10));
  const [behSuspEnd, setBehSuspEnd] = useState(() => new Date().toISOString().slice(0, 10));
  const [behDate, setBehDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [behStaffName, setBehStaffName] = useState(user.fullName);
  const [behInstructions, setBehInstructions] = useState('');

  // Create student/parent account modal
  const [showCreateAccount, setShowCreateAccount] = useState(false);
  const [newAccType, setNewAccType] = useState<'parent' | 'staff'>('parent');
  const [newEmail, setNewEmail] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newParentName, setNewParentName] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newStudentName, setNewStudentName] = useState('');
  const [newGrade, setNewGrade] = useState<string>(SCHOOL_GRADES[0]);
  const [newSection, setNewSection] = useState<string>(SCHOOL_SECTIONS[0]);
  const [newStaffRole, setNewStaffRole] = useState<'school_admin' | 'system_admin'>('school_admin');

  // Edit / Reset password modals
  const [editStudent, setEditStudent] = useState<StudentProfile | null>(null);
  const [editStaff, setEditStaff] = useState<UserAccount | null>(null);
  const [confirmDeleteNotifId, setConfirmDeleteNotifId] = useState<number | null>(null);
  const [resetTarget, setResetTarget] = useState<{ userId: number; name: string; email: string } | null>(null);
  const [resetNewPass, setResetNewPass] = useState('');

  // Notification sender state
  const [notifScope, setNotifScope] = useState<'individual' | 'broadcast'>('individual');
  const [notifStudentId, setNotifStudentId] = useState<number>(0);
  const [notifTitle, setNotifTitle] = useState('');
  const [notifBody, setNotifBody] = useState('');

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 4500);
  };

  const loadAllData = useCallback(async () => {
    try {
      const [overview, studentRes, leaveRes, behRes, resetsRes, archiveRes, attendanceRes] =
        await Promise.all([
          apiRequest<{
            stats: AdminOverviewStats;
            notifications: NotificationItem[];
            unreadCount: number;
          }>('/api/admin/overview'),
          apiRequest<{ students: StudentProfile[] }>(`/api/admin/students?q=${encodeURIComponent(searchQuery)}`),
          apiRequest<{ leaves: LeaveRequest[] }>(
            `/api/admin/leaves?status=${leaveFilter}&q=${encodeURIComponent(searchQuery)}`
          ),
          apiRequest<{ records: BehaviorRecord[] }>(`/api/admin/behaviors?q=${encodeURIComponent(searchQuery)}`),
          apiRequest<{ resets: PasswordResetItem[] }>('/api/admin/password-resets'),
          apiRequest<{ auditLogs: AuditLogItem[] }>('/api/admin/archive'),
          apiRequest<{ date: string; rollCall: RollCallRow[]; records: AttendanceRecord[] }>(
            `/api/admin/attendance?date=${encodeURIComponent(attendanceDate)}&q=${encodeURIComponent(
              searchQuery
            )}&status=${attendanceStatusFilter}`
          ),
        ]);

      setStats(overview.stats);
      setAdminNotifs(overview.notifications);
      setUnreadCount(overview.unreadCount);
      setStudents(studentRes.students);
      setLeaves(leaveRes.leaves);
      setBehaviors(behRes.records);
      setPasswordResets(resetsRes.resets);
      setAuditLogs(archiveRes.auditLogs);
      setRollCall(attendanceRes.rollCall);
      setAttendanceLogs(attendanceRes.records);

      const nextDraft: Record<number, { status: AttendanceStatus; notes: string }> = {};
      for (const row of attendanceRes.rollCall) {
        nextDraft[row.id] = {
          status: row.todayStatus || 'present',
          notes: row.todayNotes || '',
        };
      }
      setDraftAttendance(nextDraft);

      if (studentRes.students.length > 0) {
        setBehStudentId((prev) => prev || studentRes.students[0].id);
        setNotifStudentId((prev) => prev || studentRes.students[0].id);
      }

      if (user.role === 'system_admin') {
        const staffRes = await apiRequest<{
          staff: UserAccount[];
          activeStaffCount?: number;
          maxStaffAccounts?: number;
        }>('/api/admin/staff');
        setStaffList(staffRes.staff);
        setActiveStaffCount(staffRes.activeStaffCount ?? 0);
        setMaxStaffAccounts(staffRes.maxStaffAccounts ?? 2);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر تحميل بيانات لوحة التحكم.');
    } finally {
      setLoading(false);
    }
  }, [searchQuery, leaveFilter, attendanceDate, attendanceStatusFilter, user.role]);

  useEffect(() => {
    loadAllData();
  }, [loadAllData]);

  // Real-time SSE listener for incoming parent leaves & reset requests
  useEffect(() => {
    const token = getAuthToken();
    const url = token ? '/api/notifications/stream' : '/api/notifications/stream';
    const source = new EventSource(url, { withCredentials: true });

    source.addEventListener('notification', (event) => {
      try {
        const payload = JSON.parse((event as MessageEvent).data) as { title?: string; body?: string };
        if (payload.title) {
          showToast(`${payload.title}: ${payload.body || ''}`);
        }
      } catch {
        // ignore
      }
      loadAllData();
    });

    source.addEventListener('leave_updated', () => loadAllData());
    source.addEventListener('behavior_updated', () => loadAllData());
    source.addEventListener('attendance_updated', () => loadAllData());
    source.addEventListener('staff_updated', () => loadAllData());

    return () => source.close();
  }, [loadAllData]);

  const handleLeaveDecisionSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!decisionTarget) return;
    try {
      const res = await apiRequest<{ message: string }>(
        `/api/admin/leaves/${decisionTarget.leave.id}/decision`,
        {
          method: 'PATCH',
          body: JSON.stringify({
            decision: decisionTarget.decision,
            adminNote: decisionNote.trim() || undefined,
            rejectionReason:
              decisionTarget.decision === 'rejected' ? rejectionReason.trim() : undefined,
          }),
        }
      );
      showToast(res.message);
      setDecisionTarget(null);
      setDecisionNote('');
      setRejectionReason('');
      await loadAllData();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر حفظ القرار.');
    }
  };

  const handleBehaviorSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiRequest<{ message: string }>('/api/admin/behaviors', {
        method: 'POST',
        body: JSON.stringify({
          studentId: behStudentId,
          actionType: behType,
          reason: behReason.trim(),
          suspensionDays: behType === 'suspension' ? behSuspDays : undefined,
          suspensionStart: behType === 'suspension' ? behSuspStart : undefined,
          suspensionEnd: behType === 'suspension' ? behSuspEnd : undefined,
          adminInstructions: behInstructions.trim() || undefined,
          recordedDate: behDate,
          staffName: behStaffName.trim(),
        }),
      });
      showToast(res.message);
      setBehReason('');
      setBehInstructions('');
      await loadAllData();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر تسجيل الإجراء.');
    }
  };

  const handleCreateAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newAccType === 'staff' && !isValidSchoolPassword(newPassword)) {
      showToast(PASSWORD_POLICY_MESSAGE);
      return;
    }
    try {
      const res = await apiRequest<{ message: string }>('/api/admin/accounts', {
        method: 'POST',
        body: JSON.stringify({
          accountType: newAccType,
          email: newEmail.trim(),
          password: newAccType === 'staff' ? newPassword : undefined,
          parentName: newParentName.trim(),
          phone: newPhone.trim(),
          studentName: newAccType === 'parent' ? newStudentName.trim() : undefined,
          grade: newAccType === 'parent' ? newGrade.trim() : undefined,
          section: newAccType === 'parent' ? newSection.trim() : undefined,
          staffRole: newAccType === 'staff' ? newStaffRole : undefined,
        }),
      });
      showToast(res.message);
      setShowCreateAccount(false);
      setNewEmail('');
      setNewPassword('');
      setNewParentName('');
      setNewPhone('');
      setNewStudentName('');
      await loadAllData();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر إنشاء الحساب.');
    }
  };

  const handleEditStudentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editStudent) return;
    try {
      const res = await apiRequest<{ message: string }>(
        `/api/admin/accounts/${editStudent.parentUserId}`,
        {
          method: 'PATCH',
          body: JSON.stringify({
            fullName: editStudent.parentName,
            email: editStudent.parentEmail,
            phone: editStudent.parentPhone,
            studentName: editStudent.fullName,
            grade: editStudent.grade,
            section: editStudent.section,
            isActive: editStudent.isActive,
          }),
        }
      );
      showToast(res.message);
      setEditStudent(null);
      await loadAllData();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر تحديث الحساب.');
    }
  };

  const handleUnlockAccount = async (userId: number) => {
    try {
      const res = await apiRequest<{ message: string }>(`/api/admin/accounts/${userId}`, {
        method: 'PATCH',
        body: JSON.stringify({ unlockAccount: true, isActive: true }),
      });
      showToast(res.message);
      await loadAllData();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر فك القفل.');
    }
  };

  const handleResetPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetTarget) return;
    if (!isValidSchoolPassword(resetNewPass)) {
      showToast(PASSWORD_POLICY_MESSAGE);
      return;
    }
    try {
      const res = await apiRequest<{ message: string }>(
        `/api/admin/accounts/${resetTarget.userId}/reset-password`,
        {
          method: 'POST',
          body: JSON.stringify({ newPassword: resetNewPass }),
        }
      );
      showToast(res.message);
      setResetTarget(null);
      setResetNewPass('');
      await loadAllData();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر إعادة تعيين كلمة المرور.');
    }
  };

  const handleToggleStaffRole = async (staff: UserAccount, nextRole: UserRole) => {
    try {
      const res = await apiRequest<{ message: string }>(`/api/admin/staff/${staff.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ role: nextRole }),
      });
      showToast(res.message);
      await loadAllData();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر تعديل الصلاحية.');
    }
  };

  const handleStaffApproval = async (
    staff: UserAccount,
    approvalStatus: 'approved' | 'rejected' | 'pending'
  ) => {
    try {
      const res = await apiRequest<{ message: string }>(`/api/admin/staff/${staff.id}/approval`, {
        method: 'PATCH',
        body: JSON.stringify({ approvalStatus }),
      });
      showToast(res.message);
      await loadAllData();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر تحديث حالة الاعتماد.');
    }
  };

  const handleToggleStaffActive = async (staff: UserAccount) => {
    try {
      const res = await apiRequest<{ message: string }>(`/api/admin/staff/${staff.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: !staff.isActive }),
      });
      showToast(res.message);
      await loadAllData();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر تحديث حالة الحساب.');
    }
  };

  const handleDeleteStaff = async (staffId: number) => {
    try {
      const res = await apiRequest<{ message: string }>(`/api/admin/staff/${staffId}`, {
        method: 'DELETE',
      });
      setConfirmDeleteStaffId(null);
      showToast(res.message);
      await loadAllData();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر حذف الحساب الإداري.');
    }
  };

  const handleToggleStaffLoginPolicy = async (staff: UserAccount) => {
    const nextPolicy = !(staff.requireLoginApproval ?? true);
    try {
      const res = await apiRequest<{ message: string }>(`/api/admin/staff/${staff.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ requireLoginApproval: nextPolicy }),
      });
      showToast(
        nextPolicy
          ? `تم إلزام (${staff.fullName}) بموافقة الرئيس عند كل تسجيل دخول.`
          : `${res.message} (دخول مستمر حتى سحب الموافقة)`
      );
      await loadAllData();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر تحديث سياسة الدخول.');
    }
  };

  const handleEditStaffSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editStaff) return;
    try {
      const res = await apiRequest<{ message: string }>(`/api/admin/staff/${editStaff.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          fullName: editStaff.fullName,
          email: editStaff.email,
          phone: editStaff.phone || '',
          role: editStaff.role,
          isActive: editStaff.isActive,
          requireLoginApproval: editStaff.requireLoginApproval ?? true,
        }),
      });
      showToast(res.message);
      setEditStaff(null);
      await loadAllData();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر تحديث بيانات الإداري.');
    }
  };

  const handleUnlockStaff = async (staffId: number) => {
    try {
      const res = await apiRequest<{ message: string }>(`/api/admin/staff/${staffId}`, {
        method: 'PATCH',
        body: JSON.stringify({ unlockAccount: true, isActive: true }),
      });
      showToast(res.message);
      await loadAllData();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر فك القفل.');
    }
  };

  const handleDeleteNotification = async (notifId: number) => {
    try {
      const res = await apiRequest<{ message: string }>(`/api/admin/notifications/${notifId}`, {
        method: 'DELETE',
      });
      setConfirmDeleteNotifId(null);
      showToast(res.message);
      await loadAllData();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر حذف الإشعار.');
    }
  };

  const handleDeleteParentAccount = async (userId: number) => {
    try {
      const res = await apiRequest<{ message: string }>(`/api/admin/accounts/${userId}`, {
        method: 'DELETE',
      });
      setConfirmDeleteAccountUserId(null);
      showToast(res.message);
      await loadAllData();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر حذف حساب الطالب.');
    }
  };

  const handleDeleteLeave = async (leaveId: number) => {
    try {
      const res = await apiRequest<{ message: string }>(`/api/admin/leaves/${leaveId}`, {
        method: 'DELETE',
      });
      setConfirmDeleteLeaveId(null);
      showToast(res.message);
      await loadAllData();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر حذف طلب الإجازة.');
    }
  };

  const handleDeleteBehavior = async (behaviorId: number) => {
    try {
      const res = await apiRequest<{ message: string }>(`/api/admin/behaviors/${behaviorId}`, {
        method: 'DELETE',
      });
      setConfirmDeleteBehaviorId(null);
      showToast(res.message);
      await loadAllData();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر حذف السجل السلوكي.');
    }
  };

  const handleDeleteAttendance = async (attendanceId: number) => {
    try {
      const res = await apiRequest<{ message: string }>(`/api/admin/attendance/${attendanceId}`, {
        method: 'DELETE',
      });
      setConfirmDeleteAttendanceId(null);
      showToast(res.message);
      await loadAllData();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر حذف سجل الحضور.');
    }
  };

  const handleSendNotification = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiRequest<{ message: string }>('/api/admin/notifications/send', {
        method: 'POST',
        body: JSON.stringify({
          scope: notifScope,
          studentId: notifScope === 'individual' ? notifStudentId : undefined,
          title: notifTitle.trim(),
          body: notifBody.trim(),
        }),
      });
      showToast(res.message);
      setNotifTitle('');
      setNotifBody('');
      await loadAllData();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر إرسال الإشعار.');
    }
  };

  const handleMarkAdminNotifsRead = async () => {
    await apiRequest('/api/parent/notifications/read-all', { method: 'PATCH' });
    setAdminNotifs((prev) => prev.map((n) => ({ ...n, isRead: true })));
    setUnreadCount(0);
  };

  const handleQuickMarkAttendance = async (
    student: RollCallRow,
    status: AttendanceStatus
  ) => {
    const noteText = (draftAttendance[student.id]?.notes ?? student.todayNotes ?? '').trim();
    setMarkingStudentId(student.id);
    // Optimistically move the student immediately out of the pending list into the chosen category box
    setRollCall((prev) =>
      prev.map((row) =>
        row.id === student.id
          ? {
              ...row,
              todayStatus: status,
              todayNotes: noteText || null,
            }
          : row
      )
    );
    try {
      await apiRequest<{ savedCount: number; notifiedCount: number; message: string }>(
        '/api/admin/attendance',
        {
          method: 'POST',
          body: JSON.stringify({
            attendanceDate,
            entries: [
              {
                studentId: student.id,
                status,
                notes: noteText || undefined,
              },
            ],
          }),
        }
      );
      showToast(
        `تم تسجيل «${ATTENDANCE_STATUS_LABELS[status]}» للطالب ${student.fullName} ونقله إلى خانة ${ATTENDANCE_STATUS_LABELS[status]}.`
      );
      await loadAllData();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر تسجيل حالة الطالب.');
      await loadAllData();
    } finally {
      setMarkingStudentId(null);
    }
  };

  const handleReturnToPending = async (student: RollCallRow) => {
    setMarkingStudentId(student.id);
    setRollCall((prev) =>
      prev.map((row) =>
        row.id === student.id ? { ...row, todayStatus: null, todayAttendanceId: null } : row
      )
    );
    try {
      const res = await apiRequest<{ message: string }>('/api/admin/attendance/clear', {
        method: 'POST',
        body: JSON.stringify({ studentId: student.id, attendanceDate }),
      });
      showToast(res.message);
      await loadAllData();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر إرجاع الطالب لقائمة التحضير.');
      await loadAllData();
    } finally {
      setMarkingStudentId(null);
    }
  };

  const handleMarkRemainingPresent = async (pendingList: RollCallRow[]) => {
    if (pendingList.length === 0) return;
    setSavingAttendance(true);
    try {
      const entries = pendingList.map((row) => ({
        studentId: row.id,
        status: 'present' as AttendanceStatus,
        notes: draftAttendance[row.id]?.notes?.trim() || undefined,
      }));
      const res = await apiRequest<{ savedCount: number; notifiedCount: number; message: string }>(
        '/api/admin/attendance',
        {
          method: 'POST',
          body: JSON.stringify({ attendanceDate, entries }),
        }
      );
      showToast(`تم نقل جميع المتبقين (${entries.length} طالب) إلى خانة الحاضرين.`);
      await loadAllData();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر تسجيل حضور المتبقين.');
    } finally {
      setSavingAttendance(false);
    }
  };

  const navItems: Array<{ id: AdminTab; label: string; icon: React.ElementType; adminOnly?: boolean }> = [
    { id: 'overview', label: 'الرئيسية والإحصائيات', icon: LayoutDashboard },
    { id: 'attendance', label: 'الغيابات والحضور', icon: CalendarCheck2 },
    { id: 'leaves', label: `طلبات الإجازات (${stats.pendingLeaves})`, icon: FileCheck2 },
    { id: 'behaviors', label: 'سلوكيات الطالب والقرارات', icon: ShieldAlert },
    { id: 'accounts', label: 'الطلبة وأولياء الأمور', icon: Users },
    { id: 'staff', label: 'الموظفون والصلاحيات', icon: ShieldCheck, adminOnly: true },
    { id: 'notifications', label: `الإشعارات والإعلانات (${unreadCount})`, icon: Megaphone },
    { id: 'archive', label: 'الأرشيف والتقارير', icon: Archive },
    { id: 'guide', label: 'دليل الإدارة والنشر', icon: BookOpen },
  ];

  const visibleNavItems = navItems.filter((item) => !item.adminOnly || user.role === 'system_admin');

  const kpiCards = [
    { label: 'إجمالي الطلبة', value: stats.totalStudents, tone: 'text-navy-900 dark:text-white' },
    { label: 'غيابات اليوم', value: stats.todayAbsences, tone: 'text-red-600 dark:text-red-400' },
    { label: 'غياب بدون عذر', value: stats.totalUnexcusedAbsences, tone: 'text-amber-700 dark:text-amber-400' },
    { label: 'طلبات الإجازة الجديدة', value: stats.pendingLeaves, tone: 'text-amber-600 dark:text-amber-400' },
    { label: 'الطلبات المقبولة', value: stats.approvedLeaves, tone: 'text-emerald-600 dark:text-emerald-400' },
    { label: 'تحتاج مراجعة الإدارة', value: stats.reviewRequiredLeaves, tone: 'text-amber-700 dark:text-amber-300' },
    { label: 'استدعاءات أولياء الأمور', value: stats.totalSummons, tone: 'text-navy-700 dark:text-sky-400' },
    { label: 'قرارات الفصل المسجلة', value: stats.totalSuspensions, tone: 'text-red-600 dark:text-red-400' },
  ];

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex">
      {toast && (
        <div className="fixed top-4 left-4 z-50 w-80 sm:w-96 rounded-2xl bg-navy-900 dark:bg-slate-800 text-white border border-gold-500/40 p-4 shadow-xl flex items-start gap-3">
          <Bell className="h-5 w-5 text-gold-400 shrink-0 mt-0.5" />
          <p className="text-xs leading-relaxed">{toast}</p>
        </div>
      )}

      {/* Desktop RTL Sidebar (Right Side) */}
      <aside className="hidden lg:flex w-68 shrink-0 flex-col bg-navy-950 text-white border-l border-navy-800">
        <div className="p-6 border-b border-white/10 flex items-center gap-3">
          <BrandMark size="md" />
          <div className="min-w-0">
            <span className="block text-base font-bold truncate">الغد الأمثل</span>
            <span className="block text-[11px] text-gold-400 truncate">
              {ROLE_LABELS[user.role]}
            </span>
          </div>
        </div>

        <nav className="flex-1 p-4 space-y-1 overflow-y-auto">
          {visibleNavItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`w-full flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-semibold transition-colors text-right ${
                  active
                    ? 'bg-gold-500 text-navy-950'
                    : 'text-slate-300 hover:bg-white/10 hover:text-white'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-white/10 flex items-center gap-3">
          <img
            src="/src/assets/images/admin_director_avatar_1797258471628.jpg"
            alt={user.fullName}
            referrerPolicy="no-referrer"
            className="h-10 w-10 rounded-xl object-cover border border-gold-400/50 shrink-0"
          />
          <div className="min-w-0 flex-1">
            <span className="block text-xs font-bold truncate text-white">{user.fullName}</span>
            <span className="block text-[11px] text-slate-300 truncate">{user.email}</span>
          </div>
        </div>
      </aside>

      {/* Mobile Sidebar Drawer */}
      {mobileMenuOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex">
          <div className="w-72 bg-navy-950 text-white flex flex-col h-full p-4">
            <div className="flex items-center justify-between pb-4 border-b border-white/10">
              <div className="flex items-center gap-2.5">
                <BrandMark size="sm" />
                <span className="font-bold text-sm">الغد الأمثل</span>
              </div>
              <button type="button" onClick={() => setMobileMenuOpen(false)} className="p-2">
                <X className="h-5 w-5" />
              </button>
            </div>
            <nav className="mt-4 space-y-1 flex-1 overflow-y-auto">
              {visibleNavItems.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center gap-3 rounded-xl px-3.5 py-3 text-sm font-semibold text-right ${
                      activeTab === item.id ? 'bg-gold-500 text-navy-950' : 'text-slate-300'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
          </div>
          <div className="flex-1 bg-black/50" onClick={() => setMobileMenuOpen(false)} />
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar */}
        <header className="sticky top-0 z-30 h-16 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 rounded-xl border border-slate-200 dark:border-slate-700"
              aria-label="فتح القائمة"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="min-w-0">
              <span className="block text-sm sm:text-base font-bold text-navy-900 dark:text-white truncate">
                لوحة تحكم الإدارة المدرسية
              </span>
              <span className="hidden sm:block text-xs font-medium text-slate-600 dark:text-slate-300">
                {ROLE_LABELS[user.role]} · {user.fullName}
              </span>
            </div>
          </div>

          {/* Search Student by Tri-Part Name */}
          <div className="hidden md:block relative w-72 lg:w-80">
            <Search className="absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500 dark:text-slate-300" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="بحث عن طالب بالاسم الثلاثي..."
              className="w-full rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-950 pr-9 pl-4 py-2 text-xs text-slate-900 dark:text-white placeholder:text-slate-500 dark:placeholder:text-slate-400 focus:border-gold-500 focus:outline-none"
            />
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <PWAInstallButton />
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label="تبديل المظهر"
              className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-slate-300 dark:border-slate-600 text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              {isDark ? <Sun className="h-4 w-4 text-gold-400" /> : <Moon className="h-4 w-4 text-navy-900" />}
            </button>
            <button
              type="button"
              onClick={onLogout}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-600 px-3 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 min-h-[40px]"
            >
              <LogOut className="h-4 w-4" />
              <span className="hidden sm:inline">تسجيل الخروج</span>
            </button>
          </div>
        </header>

        {/* Mobile Search Bar */}
        <div className="md:hidden px-4 pt-4">
          <div className="relative">
            <Search className="absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500 dark:text-slate-300" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="ابحث عن طالب بالاسم الثلاثي..."
              className="w-full rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 pr-9 pl-4 py-2.5 text-xs text-slate-900 dark:text-white placeholder:text-slate-500 dark:placeholder:text-slate-400"
            />
          </div>
        </div>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto space-y-6">
          {loading ? (
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              {[1, 2, 3, 4, 5, 6, 7, 8].map((i) => (
                <div key={i} className="h-24 rounded-2xl bg-slate-200/70 dark:bg-slate-800/70 animate-pulse" />
              ))}
            </div>
          ) : activeTab === 'overview' ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h1 className="text-xl sm:text-2xl font-bold text-navy-900 dark:text-white">
                    نظرة عامة وإحصائيات المدرسة
                  </h1>
                  <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
                    متابعة حية ومتزامنة لكافة طلبات الإجازات والسلوكيات والحسابات
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setNewAccType('parent');
                      setShowCreateAccount(true);
                    }}
                    className="inline-flex items-center gap-2 rounded-xl bg-navy-900 dark:bg-gold-500 text-white dark:text-navy-950 px-4 py-2.5 text-xs font-bold"
                  >
                    <UserPlus className="h-4 w-4" />
                    <span>إضافة طالب وولي أمر</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('attendance')}
                    className="inline-flex items-center gap-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 px-4 py-2.5 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    <CalendarCheck2 className="h-4 w-4 text-navy-700 dark:text-gold-400" />
                    <span>تسجيل الغياب اليومي</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('behaviors')}
                    className="inline-flex items-center gap-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 px-4 py-2.5 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    <ShieldAlert className="h-4 w-4 text-amber-600 dark:text-amber-400" />
                    <span>تسجيل إجراء سلوكي</span>
                  </button>
                </div>
              </div>

              {/* Supreme President Authority Card */}
              {user.role === 'system_admin' && (
                <section className="rounded-2xl border-[1.5px] border-gold-500 bg-gradient-to-l from-navy-950 via-navy-900 to-navy-800 text-white p-5 shadow-md flex flex-col md:flex-row md:items-center justify-between gap-4">
                  <div className="space-y-1">
                    <div className="inline-flex items-center gap-2 text-xs font-bold text-gold-300">
                      <ShieldCheck className="h-4 w-4 text-gold-400" />
                      <span>أعلى رتبة في المنصة · صلاحية شاملة مطلقة</span>
                    </div>
                    <h2 className="text-base sm:text-lg font-bold text-white">
                      حساب الرئيس (صاحب جميع المسؤوليات) — {user.fullName}
                    </h2>
                    <p className="text-xs text-slate-200 leading-relaxed max-w-2xl">
                      تملك كامل الصلاحيات لإدارة المنصة: اعتماد أو رفض تسجيل دخول الإدارة، تعيين أو سحب الموافقة، تعديل وحذف الطلبة والإجازات والسلوكيات والغيابات والإشعارات، واستخراج النسخ الاحتياطية الكاملة.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setActiveTab('staff')}
                      className="rounded-xl bg-gold-500 hover:bg-gold-400 text-navy-950 px-4 py-2.5 text-xs font-bold"
                    >
                      إدارة وموافقات الإدارة ({activeStaffCount}/{maxStaffAccounts})
                    </button>
                  </div>
                </section>
              )}

              {/* Pending Admin Approvals Alert Banner exclusively for the President */}
              {user.role === 'system_admin' &&
                staffList.filter((s) => s.approvalStatus === 'pending').length > 0 && (
                  <section className="gold-note-box p-5 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h2 className="text-sm sm:text-base font-bold text-navy-900 dark:text-gold-300">
                          طلبات تسجيل دخول الإدارة بانتظار موافقة الرئيس
                        </h2>
                        <p className="text-xs font-medium mt-0.5">
                          لا يمكن لأي حساب إداري تسجيل الدخول إلا بموافقتك بصفتك الرئيس وصاحب جميع المسؤوليات ({activeStaffCount} / {maxStaffAccounts} مستخدم حالياً).
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setActiveTab('staff')}
                        className="text-xs font-bold text-navy-900 dark:text-gold-300 underline"
                      >
                        إدارة الصلاحيات الكاملة
                      </button>
                    </div>
                    <div className="divide-y divide-gold-500/30">
                      {staffList
                        .filter((s) => s.approvalStatus === 'pending')
                        .map((pending) => (
                          <div
                            key={pending.id}
                            className="py-3 first:pt-1 last:pb-1 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                          >
                            <div className="text-xs space-y-0.5">
                              <strong className="block text-sm text-navy-900 dark:text-white">
                                {pending.fullName}
                              </strong>
                              <span dir="ltr" className="font-mono">
                                {pending.email}
                              </span>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              <button
                                type="button"
                                disabled={activeStaffCount >= maxStaffAccounts}
                                onClick={() => handleStaffApproval(pending, 'approved')}
                                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-3.5 py-2 text-xs font-bold disabled:opacity-50"
                              >
                                <CheckCircle2 className="h-4 w-4" />
                                <span>موافقة الرئيس ومنح الدخول</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleStaffApproval(pending, 'rejected')}
                                className="inline-flex items-center gap-1.5 rounded-xl border border-red-400 text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/40 px-3.5 py-2 text-xs font-bold"
                              >
                                <XCircle className="h-4 w-4" />
                                <span>رفض</span>
                              </button>
                            </div>
                          </div>
                        ))}
                    </div>
                  </section>
                )}

              {/* 8 Required KPI Metrics */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                {kpiCards.map((kpi) => (
                  <div
                    key={kpi.label}
                    className="rounded-2xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-5"
                  >
                    <span className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
                      {kpi.label}
                    </span>
                    <span className={`mt-2 block text-2xl sm:text-3xl font-bold tabular-nums ${kpi.tone}`}>
                      {kpi.value}
                    </span>
                  </div>
                ))}
              </div>

              {/* Recent Pending Leave Requests + Recent Behaviors */}
              <div className="grid gap-6 lg:grid-cols-2">
                <div className="rounded-2xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-6">
                  <div className="flex items-center justify-between mb-4">
                    <h2 className="text-base font-bold text-navy-900 dark:text-white">
                      أحدث طلبات الإجازة الواردة
                    </h2>
                    <button
                      type="button"
                      onClick={() => setActiveTab('leaves')}
                      className="text-xs font-bold text-navy-800 dark:text-gold-300 hover:underline"
                    >
                      معالجة الكل
                    </button>
                  </div>

                  {leaves.length === 0 ? (
                    <p className="py-8 text-center text-sm text-slate-600 dark:text-slate-300">لا توجد طلبات مطابقة.</p>
                  ) : (
                    <div className="divide-y divide-slate-200 dark:divide-slate-800">
                      {leaves.slice(0, 5).map((l) => (
                        <div key={l.id} className="py-3.5 first:pt-0 last:pb-0 flex items-center justify-between gap-3">
                          <div className="min-w-0">
                            <p className="text-sm font-bold text-slate-900 dark:text-white truncate">
                              {l.studentName}
                            </p>
                            <p className="text-xs font-medium text-slate-600 dark:text-slate-300 tabular-nums">
                              {LEAVE_TYPE_LABELS[l.leaveType]} · {formatArabicDate(l.startDate)}
                            </p>
                          </div>
                          {l.status === 'pending' ? (
                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => setDecisionTarget({ leave: l, decision: 'approved' })}
                                className="rounded-lg bg-emerald-600 text-white px-2.5 py-1.5 text-xs font-bold hover:bg-emerald-700"
                              >
                                موافق
                              </button>
                              <button
                                type="button"
                                onClick={() => setDecisionTarget({ leave: l, decision: 'review_required' })}
                                className="rounded-lg bg-amber-500 text-navy-950 px-2.5 py-1.5 text-xs font-bold hover:bg-amber-400"
                              >
                                راجع الإدارة
                              </button>
                            </div>
                          ) : (
                            <span className="text-xs font-bold text-slate-600 dark:text-slate-300 shrink-0">
                              {LEAVE_STATUS_LABELS[l.status]}
                            </span>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="rounded-2xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-6">
                  <div className="flex items-center justify-between mb-4">
                    <h2 className="text-base font-bold text-navy-900 dark:text-white">
                      أحدث الإجراءات السلوكية والاستدعاءات
                    </h2>
                    <button
                      type="button"
                      onClick={() => setActiveTab('behaviors')}
                      className="text-xs font-bold text-navy-800 dark:text-gold-300 hover:underline"
                    >
                      السجل الكامل
                    </button>
                  </div>

                  {behaviors.length === 0 ? (
                    <p className="py-8 text-center text-sm text-slate-600 dark:text-slate-300">لا توجد سجلات بعد.</p>
                  ) : (
                    <div className="divide-y divide-slate-200 dark:divide-slate-800">
                      {behaviors.slice(0, 5).map((b) => (
                        <div key={b.id} className="py-3.5 first:pt-0 last:pb-0 space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-sm font-bold text-slate-900 dark:text-white">{b.studentName}</span>
                            <span className="text-xs font-bold text-amber-700 dark:text-amber-300">
                              {BEHAVIOR_TYPE_LABELS[b.actionType]}
                            </span>
                          </div>
                          <div className="gold-note-box py-2 px-3 text-xs line-clamp-2">{b.reason}</div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </>
          ) : activeTab === 'attendance' ? (() => {
            const filteredRollCall = rollCall.filter((r) => {
              if (attendanceGradeFilter !== 'all' && r.grade !== attendanceGradeFilter) return false;
              if (attendanceSectionFilter !== 'all' && r.section !== attendanceSectionFilter) return false;
              return true;
            });

            const pendingList = filteredRollCall.filter((r) => !r.todayStatus);
            const absentUnexcusedList = filteredRollCall.filter((r) => r.todayStatus === 'absent_unexcused');
            const absentExcusedList = filteredRollCall.filter((r) => r.todayStatus === 'absent_excused');
            const lateList = filteredRollCall.filter((r) => r.todayStatus === 'late');
            const presentList = filteredRollCall.filter((r) => r.todayStatus === 'present');

            const recordedCount =
              presentList.length + absentUnexcusedList.length + absentExcusedList.length + lateList.length;
            const dailyRate =
              recordedCount > 0
                ? Math.round(((presentList.length + lateList.length) / recordedCount) * 100)
                : 100;

            const boxTabs: Array<{
              id: AttendanceBoxTab;
              label: string;
              count: number;
              tone: string;
            }> = [
              {
                id: 'pending',
                label: 'بانتظار التحضير',
                count: pendingList.length,
                tone: 'border-gold-600 dark:border-gold-400 text-navy-900 dark:text-gold-300',
              },
              {
                id: 'absent_unexcused',
                label: 'غياب بدون عذر',
                count: absentUnexcusedList.length,
                tone: 'border-red-500 text-red-700 dark:text-red-400',
              },
              {
                id: 'absent_excused',
                label: 'غياب بعذر',
                count: absentExcusedList.length,
                tone: 'border-sky-600 text-navy-800 dark:text-sky-300',
              },
              {
                id: 'late',
                label: 'تأخر صباحي',
                count: lateList.length,
                tone: 'border-amber-500 text-amber-800 dark:text-amber-300',
              },
              {
                id: 'present',
                label: 'الحاضرون',
                count: presentList.length,
                tone: 'border-emerald-600 text-emerald-700 dark:text-emerald-400',
              },
              {
                id: 'history',
                label: 'السجل التاريخي',
                count: attendanceLogs.length,
                tone: 'border-slate-500 text-slate-800 dark:text-slate-200',
              },
            ];

            const activeBucketRows =
              attendanceBoxTab === 'pending'
                ? pendingList
                : attendanceBoxTab === 'absent_unexcused'
                  ? absentUnexcusedList
                  : attendanceBoxTab === 'absent_excused'
                    ? absentExcusedList
                    : attendanceBoxTab === 'late'
                      ? lateList
                      : presentList;

            const activeBucketTitle =
              attendanceBoxTab === 'pending'
                ? `قائمة بانتظار التحضير ليوم ${formatArabicDate(attendanceDate)}`
                : attendanceBoxTab === 'absent_unexcused'
                  ? `خانة الغياب بدون عذر — ${formatArabicDate(attendanceDate)}`
                  : attendanceBoxTab === 'absent_excused'
                    ? `خانة الغياب بعذر — ${formatArabicDate(attendanceDate)}`
                    : attendanceBoxTab === 'late'
                      ? `خانة التأخر الصباحي — ${formatArabicDate(attendanceDate)}`
                      : `خانة الحاضرين — ${formatArabicDate(attendanceDate)}`;

            return (
            <div className="space-y-6">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div>
                  <h1 className="text-xl font-bold text-navy-900 dark:text-white">
                    إدارة الغيابات والحضور اليومي
                  </h1>
                  <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
                    بمجرد تحديد حالة الطالب (غياب بدون عذر، غياب بعذر، تأخر، أو حاضر) يختفي تلقائياً من قائمة التحضير وينتقل مباشرة إلى خانته المخصصة
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <label className="inline-flex items-center gap-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-semibold">
                    <span className="text-slate-700 dark:text-slate-200">تاريخ التحضير:</span>
                    <input
                      type="date"
                      value={attendanceDate}
                      onChange={(e) => setAttendanceDate(e.target.value)}
                      className="bg-transparent text-slate-900 dark:text-white font-bold tabular-nums focus:outline-none"
                    />
                  </label>

                  <select
                    value={attendanceGradeFilter}
                    onChange={(e) => setAttendanceGradeFilter(e.target.value)}
                    aria-label="تصفية حسب الصف"
                    className="rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-900 dark:text-slate-100"
                  >
                    <option value="all">جميع الصفوف</option>
                    {SCHOOL_GRADES.map((g) => (
                      <option key={g} value={g}>
                        {g}
                      </option>
                    ))}
                  </select>

                  <select
                    value={attendanceSectionFilter}
                    onChange={(e) => setAttendanceSectionFilter(e.target.value)}
                    aria-label="تصفية حسب الشعبة"
                    className="rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-900 dark:text-slate-100"
                  >
                    <option value="all">جميع الشعب</option>
                    {SCHOOL_SECTIONS.map((sec) => (
                      <option key={sec} value={sec}>
                        شعبة {sec}
                      </option>
                    ))}
                  </select>

                  <button
                    type="button"
                    onClick={() => handleMarkRemainingPresent(pendingList)}
                    disabled={savingAttendance || pendingList.length === 0}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-navy-900 hover:bg-navy-800 dark:bg-gold-500 dark:hover:bg-gold-400 text-white dark:text-navy-950 px-4 py-2.5 text-xs font-bold disabled:opacity-50"
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    <span>
                      {savingAttendance ? 'جاري التحضير...' : `تحضير جميع المتبقين كحاضر (${pendingList.length})`}
                    </span>
                  </button>
                </div>
              </div>

              {/* Live Categorized Folder Tabs with Counts */}
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
                {boxTabs.map((tab) => {
                  const selected = attendanceBoxTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setAttendanceBoxTab(tab.id)}
                      className={`text-right rounded-2xl border p-3.5 transition-all ${
                        selected
                          ? `border-2 bg-navy-900 text-white dark:bg-slate-800 ${tab.tone} shadow-md`
                          : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-gold-500'
                      }`}
                    >
                      <span
                        className={`block text-[11px] font-bold ${
                          selected ? 'text-gold-300' : 'text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {tab.label}
                      </span>
                      <span
                        className={`mt-1 block text-2xl font-bold tabular-nums ${
                          selected ? 'text-white' : tab.tone.split(' ').slice(1).join(' ')
                        }`}
                      >
                        {tab.count}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Active Status Bucket or Pending Roll Call */}
              {attendanceBoxTab !== 'history' ? (
                <section className="rounded-2xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 overflow-hidden">
                  <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-700 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="text-base font-bold text-navy-900 dark:text-white">
                        {activeBucketTitle}
                      </h2>
                      <p className="text-xs font-medium text-slate-600 dark:text-slate-300 mt-0.5">
                        نسبة المواظبة المسجلة اليوم: <strong className="tabular-nums">{dailyRate}%</strong> ({recordedCount} من {filteredRollCall.length} طالب)
                      </p>
                    </div>
                    <span className="text-xs font-bold text-slate-700 dark:text-slate-200 tabular-nums">
                      العدد في هذه الخانة: {activeBucketRows.length}
                    </span>
                  </div>

                  {activeBucketRows.length === 0 ? (
                    <div className="py-12 px-6 text-center space-y-2">
                      <p className="text-sm font-bold text-navy-900 dark:text-white">
                        {attendanceBoxTab === 'pending'
                          ? 'تم تحضير جميع الطلبة لهذا اليوم بالكامل!'
                          : 'لا يوجد طلبة في هذه الخانة للتاريخ والصف المحدد.'}
                      </p>
                      <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
                        {attendanceBoxTab === 'pending'
                          ? 'يمكنك تصفح كل خانة بالأعلى (غياب بدون عذر، غياب بعذر، تأخر صباحي، الحاضرون) لمراجعة أو تعديل أي طالب.'
                          : 'عند تعيين هذه الحالة لأي طالب من قائمة التحضير سيظهر هنا مباشرة.'}
                      </p>
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-200 dark:divide-slate-800">
                      {activeBucketRows.map((student) => {
                        const noteValue = draftAttendance[student.id]?.notes ?? student.todayNotes ?? '';
                        const isBusy = markingStudentId === student.id;
                        const statuses: Array<{
                          value: AttendanceStatus;
                          label: string;
                          btnClass: string;
                        }> = [
                          {
                            value: 'present',
                            label: 'حاضر',
                            btnClass:
                              'border-emerald-600 bg-emerald-600 hover:bg-emerald-700 text-white',
                          },
                          {
                            value: 'absent_unexcused',
                            label: 'غياب بدون عذر',
                            btnClass:
                              'border-red-600 bg-red-600 hover:bg-red-700 text-white',
                          },
                          {
                            value: 'absent_excused',
                            label: 'غياب بعذر',
                            btnClass:
                              'border-navy-800 bg-navy-800 hover:bg-navy-700 dark:border-sky-600 dark:bg-sky-600 dark:hover:bg-sky-500 text-white',
                          },
                          {
                            value: 'late',
                            label: 'تأخر صباحي',
                            btnClass:
                              'border-amber-500 bg-amber-500 hover:bg-amber-400 text-navy-950',
                          },
                        ];

                        return (
                          <div
                            key={student.id}
                            className="p-4 sm:px-5 flex flex-col xl:flex-row xl:items-center justify-between gap-4 hover:bg-slate-50/70 dark:hover:bg-slate-800/30"
                          >
                            <div className="min-w-0 space-y-1.5">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-sm font-bold text-navy-900 dark:text-white">
                                  {student.fullName}
                                </span>
                                <span className="text-slate-500 dark:text-slate-400">·</span>
                                <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                                  {student.grade} ({student.section})
                                </span>
                              </div>
                              <div className="flex flex-wrap items-center gap-2 text-[11px] font-medium text-slate-600 dark:text-slate-300 tabular-nums">
                                <span>إجمالي بدون عذر: {student.totalUnexcused}</span>
                                <span>·</span>
                                <span>بعذر: {student.totalExcused}</span>
                                <span>·</span>
                                <span>تأخر: {student.totalLate}</span>
                                {student.excuseSource === 'leave_approved' && (
                                  <>
                                    <span>·</span>
                                    <span className="font-bold text-emerald-700 dark:text-emerald-400">
                                      مغطى بإجازة معتمدة
                                    </span>
                                  </>
                                )}
                                {student.totalUnexcused >= 3 && (
                                  <>
                                    <span>·</span>
                                    <span className="font-bold text-red-700 dark:text-red-400">
                                      إنذار تكرار غياب (3+ أيام)
                                    </span>
                                    <span>·</span>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setBehStudentId(student.id);
                                        setBehType('parent_summons');
                                        setBehReason(
                                          `استدعاء لمتابعة تكرار الغياب بدون عذر (${student.totalUnexcused} أيام مسجلة).`
                                        );
                                        setActiveTab('behaviors');
                                      }}
                                      className="font-bold text-navy-800 dark:text-gold-300 hover:underline"
                                    >
                                      إصدار استدعاء ولي أمر
                                    </button>
                                  </>
                                )}
                              </div>
                            </div>

                            <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 shrink-0">
                              <input
                                type="text"
                                value={noteValue}
                                onChange={(e) =>
                                  setDraftAttendance((prev) => ({
                                    ...prev,
                                    [student.id]: {
                                      status: prev[student.id]?.status || student.todayStatus || 'present',
                                      notes: e.target.value,
                                    },
                                  }))
                                }
                                placeholder="ملاحظة بإطار ذهبي (اختياري)..."
                                className="w-full sm:w-52 rounded-xl border-[1.5px] border-gold-600 dark:border-gold-400 bg-[#FFFDF5] dark:bg-[#161F33] px-3 py-2 text-xs font-medium text-slate-900 dark:text-amber-50 placeholder:text-slate-600 dark:placeholder:text-amber-200/70 focus:border-gold-500 focus:outline-none"
                              />

                              <div className="flex flex-wrap items-center gap-1.5">
                                {statuses
                                  .filter((st) => st.value !== student.todayStatus)
                                  .map((st) => (
                                    <button
                                      key={st.value}
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() => handleQuickMarkAttendance(student, st.value)}
                                      className={`rounded-lg border px-3 py-2 text-xs font-bold transition-colors whitespace-nowrap disabled:opacity-50 ${
                                        attendanceBoxTab === 'pending'
                                          ? st.btnClass
                                          : 'border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-100 hover:border-gold-500'
                                      }`}
                                    >
                                      {attendanceBoxTab === 'pending' ? st.label : `نقل إلى: ${st.label}`}
                                    </button>
                                  ))}

                                {attendanceBoxTab !== 'pending' && (
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => handleReturnToPending(student)}
                                    className="rounded-lg border border-slate-300 dark:border-slate-600 px-3 py-2 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
                                  >
                                    إرجاع للتحضير
                                  </button>
                                )}
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>
              ) : (
                /* Full Historical Attendance & Absences Log */
                <section className="rounded-2xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-4">
                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                    <div>
                      <h2 className="text-base font-bold text-navy-900 dark:text-white">
                        سجل الغيابات والحضور التاريخي
                      </h2>
                      <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
                        مراجعة كافة الغيابات المسجلة عبر الأيام مع التصدير المباشر لملفات Excel
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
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
                            onClick={() => setAttendanceStatusFilter(key)}
                            className={`rounded-lg px-3 py-1.5 text-xs font-bold whitespace-nowrap ${
                              attendanceStatusFilter === key
                                ? 'bg-white dark:bg-slate-900 text-navy-900 dark:text-gold-300 shadow-sm'
                                : 'text-slate-700 dark:text-slate-200'
                            }`}
                          >
                            {label}
                          </button>
                        ))}
                      </div>

                      <a
                        href="/api/admin/export/csv?type=attendance"
                        className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-100 px-3.5 py-2 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800"
                      >
                        <Download className="h-4 w-4" />
                        <span>تصدير الغيابات CSV</span>
                      </a>
                    </div>
                  </div>

                  {attendanceLogs.length === 0 ? (
                    <p className="py-10 text-center text-sm font-medium text-slate-600 dark:text-slate-300">
                      لا توجد سجلات حضور أو غياب مطابقة للفلتر الحالي.
                    </p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-right text-xs">
                        <thead className="bg-slate-100 dark:bg-slate-950 border-b border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200">
                          <tr>
                            <th className="py-3 px-4 font-bold">الطالب</th>
                            <th className="py-3 px-4 font-bold">التاريخ</th>
                            <th className="py-3 px-4 font-bold">الحالة</th>
                            <th className="py-3 px-4 font-bold">الملاحظات / العذر</th>
                            <th className="py-3 px-4 font-bold">المسؤول</th>
                            {user.role === 'system_admin' && <th className="py-3 px-4 font-bold">إدارة الرئيس</th>}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                          {attendanceLogs.map((rec) => (
                            <tr key={rec.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                              <td className="py-3 px-4 font-bold text-navy-900 dark:text-white">
                                {rec.studentName}
                              </td>
                              <td className="py-3 px-4 tabular-nums font-medium text-slate-700 dark:text-slate-200">
                                {formatArabicDate(rec.attendanceDate)}
                              </td>
                              <td className="py-3 px-4 font-bold">
                                <span
                                  className={
                                    rec.status === 'absent_unexcused'
                                      ? 'text-red-700 dark:text-red-400'
                                      : rec.status === 'late'
                                        ? 'text-amber-700 dark:text-amber-300'
                                        : rec.status === 'absent_excused'
                                          ? 'text-navy-800 dark:text-sky-300'
                                          : 'text-emerald-700 dark:text-emerald-400'
                                  }
                                >
                                  {ATTENDANCE_STATUS_LABELS[rec.status]}
                                </span>
                              </td>
                              <td className="py-3 px-4 text-slate-700 dark:text-slate-200">
                                {rec.notes ? (
                                  <div className="gold-note-box py-1.5 px-2.5 text-xs">
                                    {rec.notes}
                                  </div>
                                ) : rec.excuseSource === 'leave_approved' ? (
                                  <div className="gold-note-box py-1.5 px-2.5 text-xs">إجازة معتمدة</div>
                                ) : (
                                  '—'
                                )}
                              </td>
                              <td className="py-3 px-4 font-medium text-slate-700 dark:text-slate-300">{rec.recordedByName}</td>
                              {user.role === 'system_admin' && (
                                <td className="py-3 px-4">
                                  {confirmDeleteAttendanceId === rec.id ? (
                                    <span className="inline-flex items-center gap-1.5">
                                      <button
                                        type="button"
                                        onClick={() => handleDeleteAttendance(rec.id)}
                                        className="rounded-lg bg-red-600 text-white px-2.5 py-1 text-[11px] font-bold"
                                      >
                                        تأكيد
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setConfirmDeleteAttendanceId(null)}
                                        className="rounded-lg border border-slate-300 dark:border-slate-600 px-2 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200"
                                      >
                                        تراجع
                                      </button>
                                    </span>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeleteAttendanceId(rec.id)}
                                      title="حذف السجل"
                                      className="inline-flex items-center gap-1 text-red-700 dark:text-red-400 font-bold hover:underline"
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                      <span>حذف</span>
                                    </button>
                                  )}
                                </td>
                              )}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>
              )}
            </div>
            );
          })() : activeTab === 'leaves' ? (
            <div className="space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <h1 className="text-xl font-bold text-navy-900 dark:text-white">معالجة طلبات الإجازات</h1>
                  <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
                    اختر «موافق» لاعتماد الإجازة، أو «راجع الإدارة» لتحويلها للمراجعة، مع إشعار ولي الأمر فوراً
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-1 rounded-xl bg-slate-200 dark:bg-slate-800 p-1">
                  {(
                    [
                      ['all', 'الكل'],
                      ['pending', 'قيد الانتظار'],
                      ['approved', 'المقبولة'],
                      ['review_required', 'مراجعة الإدارة'],
                      ['rejected', 'المرفوضة'],
                    ] as Array<['all' | LeaveStatus, string]>
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setLeaveFilter(key)}
                      className={`rounded-lg px-3 py-2 text-xs font-bold whitespace-nowrap ${
                        leaveFilter === key
                          ? 'bg-white dark:bg-slate-900 text-navy-900 dark:text-gold-300 shadow-sm'
                          : 'text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {leaves.length === 0 ? (
                <div className="rounded-2xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-12 text-center text-sm font-medium text-slate-600 dark:text-slate-300">
                  لا توجد طلبات إجازة مطابقة لخيارات البحث الحالية.
                </div>
              ) : (
                <div className="space-y-4">
                  {leaves.map((l) => (
                    <div
                      key={l.id}
                      className="rounded-2xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-5"
                    >
                      <div className="space-y-2 flex-1">
                        <div className="flex flex-wrap items-center gap-2 text-sm">
                          <span className="font-bold text-navy-900 dark:text-white">{l.studentName}</span>
                          <span className="text-slate-500 dark:text-slate-400">·</span>
                          <span className="text-xs font-medium text-slate-600 dark:text-slate-300">{l.studentGrade} ({l.studentSection})</span>
                          <span className="text-slate-500 dark:text-slate-400">·</span>
                          <span className="text-xs font-bold text-navy-800 dark:text-gold-300">
                            {LEAVE_TYPE_LABELS[l.leaveType]}
                          </span>
                        </div>
                        <div className="gold-note-box text-sm leading-relaxed">
                          <strong className="block text-xs mb-1">سبب الطلب وملاحظات ولي الأمر:</strong>
                          {l.reason}
                        </div>
                        {l.adminNote && (
                          <div className="gold-note-box text-xs">
                            <strong>ملاحظة الإدارة:</strong> {l.adminNote}
                          </div>
                        )}
                        {l.status === 'rejected' && l.rejectionReason && (
                          <div className="gold-note-box text-xs text-red-800 dark:text-red-200">
                            <strong>سبب الرفض:</strong> {l.rejectionReason}
                          </div>
                        )}
                        <div className="flex flex-wrap items-center gap-3 text-xs font-medium text-slate-600 dark:text-slate-300 tabular-nums">
                          <span>الفترة: {formatArabicDate(l.startDate)} إلى {formatArabicDate(l.endDate)}</span>
                          <span>·</span>
                          <span>ولي الأمر: {l.parentName}</span>
                          <span>·</span>
                          <span>الحالة: <strong className="text-slate-900 dark:text-white">{LEAVE_STATUS_LABELS[l.status]}</strong></span>
                        </div>

                        {l.attachmentId && (
                          <a
                            href={`/api/attachments/${l.attachmentId}`}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1.5 text-xs font-bold text-navy-800 dark:text-gold-300 hover:underline pt-1"
                          >
                            <Paperclip className="h-3.5 w-3.5" />
                            <span>فتح التقرير الطبي / المرفق ({l.attachmentName})</span>
                          </a>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => setDecisionTarget({ leave: l, decision: 'approved' })}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2.5 text-xs font-bold min-h-[40px]"
                        >
                          <CheckCircle2 className="h-4 w-4" />
                          <span>موافق</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setDecisionTarget({ leave: l, decision: 'review_required' })}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-navy-950 px-4 py-2.5 text-xs font-bold min-h-[40px]"
                        >
                          <AlertTriangle className="h-4 w-4" />
                          <span>راجع الإدارة</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setDecisionTarget({ leave: l, decision: 'rejected' })}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-red-400 dark:border-red-700 text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/40 px-4 py-2.5 text-xs font-bold min-h-[40px]"
                        >
                          <XCircle className="h-4 w-4" />
                          <span>رفض</span>
                        </button>
                        {user.role === 'system_admin' && (
                          confirmDeleteLeaveId === l.id ? (
                            <span className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleDeleteLeave(l.id)}
                                className="rounded-xl bg-red-600 text-white px-3 py-2 text-xs font-bold"
                              >
                                تأكيد الحذف
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteLeaveId(null)}
                                className="rounded-xl border border-slate-300 dark:border-slate-600 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200"
                              >
                                تراجع
                              </button>
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteLeaveId(l.id)}
                              title="حذف طلب الإجازة (صلاحية الرئيس)"
                              className="inline-flex items-center gap-1 rounded-xl border border-red-300 dark:border-red-800 px-3 py-2.5 text-xs font-bold text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40"
                            >
                              <Trash2 className="h-4 w-4" />
                              <span>حذف</span>
                            </button>
                          )
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : activeTab === 'behaviors' ? (
            <div className="grid gap-8 lg:grid-cols-12">
              {/* Record Behavior Form */}
              <section className="lg:col-span-5 rounded-2xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-6 h-fit">
                <h1 className="text-lg font-bold text-navy-900 dark:text-white">
                  تسجيل سلوك أو استدعاء أو قرار فصل
                </h1>
                <p className="mt-1 text-xs font-medium text-slate-600 dark:text-slate-300">
                  يُحفظ الإجراء في ملف الطالب ويصل إشعار فوري إلى ولي الأمر
                </p>

                <form onSubmit={handleBehaviorSubmit} className="mt-5 space-y-4">
                  <div>
                    <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1.5">
                      1. اسم الطالب الثلاثي *
                    </label>
                    <select
                      required
                      value={behStudentId}
                      onChange={(e) => setBehStudentId(Number(e.target.value))}
                      className="w-full rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-950 px-3.5 py-2.5 text-sm text-slate-900 dark:text-white"
                    >
                      {students.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.fullName} ({s.grade})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1.5">
                      2. نوع الإجراء *
                    </label>
                    <select
                      value={behType}
                      onChange={(e) => setBehType(e.target.value as BehaviorActionType)}
                      className="w-full rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-950 px-3.5 py-2.5 text-sm text-slate-900 dark:text-white"
                    >
                      <option value="parent_summons">استدعاء ولي أمر</option>
                      <option value="suspension">فصل الطالب</option>
                      <option value="misconduct">سوء سلوك الطالب</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1.5">
                      3. سبب الاستدعاء أو الفصل أو الملاحظة السلوكية *
                    </label>
                    <textarea
                      required
                      rows={3}
                      value={behReason}
                      onChange={(e) => setBehReason(e.target.value)}
                      placeholder="اكتب السبب والتفاصيل الموثقة..."
                      className="w-full rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-950 px-3.5 py-2.5 text-sm text-slate-900 dark:text-white placeholder:text-slate-500 dark:placeholder:text-slate-400"
                    />
                  </div>

                  {/* Conditional Suspension Fields */}
                  {behType === 'suspension' && (
                    <div className="rounded-xl border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 p-4 space-y-3">
                      <div>
                        <label className="block text-xs font-bold text-red-900 dark:text-red-200 mb-1">
                          4. مدة الفصل (بالأيام) *
                        </label>
                        <input
                          type="number"
                          min={1}
                          max={90}
                          required
                          value={behSuspDays}
                          onChange={(e) => setBehSuspDays(Number(e.target.value))}
                          className="w-full rounded-xl border border-red-300 dark:border-red-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-white tabular-nums"
                        />
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="block text-[11px] font-bold text-red-900 dark:text-red-200 mb-1">
                            بداية الفصل *
                          </label>
                          <input
                            type="date"
                            required
                            value={behSuspStart}
                            onChange={(e) => setBehSuspStart(e.target.value)}
                            className="w-full rounded-xl border border-red-300 dark:border-red-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-xs text-slate-900 dark:text-white tabular-nums"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-bold text-red-900 dark:text-red-200 mb-1">
                            نهاية الفصل *
                          </label>
                          <input
                            type="date"
                            required
                            value={behSuspEnd}
                            onChange={(e) => setBehSuspEnd(e.target.value)}
                            className="w-full rounded-xl border border-red-300 dark:border-red-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-xs text-slate-900 dark:text-white tabular-nums"
                          />
                        </div>
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1.5">
                        5. تاريخ تسجيل الملاحظة *
                      </label>
                      <input
                        type="date"
                        required
                        value={behDate}
                        onChange={(e) => setBehDate(e.target.value)}
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-white tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1.5">
                        6. اسم الموظف أو الإداري *
                      </label>
                      <input
                        type="text"
                        required
                        value={behStaffName}
                        onChange={(e) => setBehStaffName(e.target.value)}
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-white"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1.5">
                      تعليمات أو ملاحظات الإدارة لولي الأمر (تظهر بإطار ذهبي)
                    </label>
                    <input
                      type="text"
                      value={behInstructions}
                      onChange={(e) => setBehInstructions(e.target.value)}
                      placeholder="مثال: الحضور لمكتب المرشد الساعة 9 صباحاً..."
                      className="w-full rounded-xl border-[1.5px] border-gold-600 dark:border-gold-400 bg-[#FFFDF5] dark:bg-[#161F33] px-3.5 py-2.5 text-sm text-slate-900 dark:text-amber-50 placeholder:text-slate-500 dark:placeholder:text-amber-200/70 focus:outline-none"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={students.length === 0}
                    className="w-full rounded-xl bg-navy-900 hover:bg-navy-800 dark:bg-gold-500 dark:hover:bg-gold-400 text-white dark:text-navy-950 py-3 text-sm font-bold min-h-[46px] disabled:opacity-50"
                  >
                    حفظ الإجراء وإرسال إشعار فوري
                  </button>
                </form>
              </section>

              {/* Behavior History List */}
              <section className="lg:col-span-7 rounded-2xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-6">
                <h2 className="text-lg font-bold text-navy-900 dark:text-white mb-4">
                  سجل السلوكيات والاستدعاءات وقرارات الفصل
                </h2>
                {behaviors.length === 0 ? (
                  <p className="py-12 text-center text-sm font-medium text-slate-600 dark:text-slate-300">لا توجد سجلات سلوكية مطابقة.</p>
                ) : (
                  <div className="space-y-3">
                    {behaviors.map((b) => (
                      <div key={b.id} className="rounded-xl border border-slate-300 dark:border-slate-700 p-4 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-sm text-navy-900 dark:text-white">{b.studentName}</span>
                          <span
                            className={`text-xs font-bold ${
                              b.actionType === 'suspension'
                                ? 'text-red-700 dark:text-red-400'
                                : b.actionType === 'parent_summons'
                                  ? 'text-amber-700 dark:text-amber-300'
                                  : 'text-slate-700 dark:text-slate-200'
                            }`}
                          >
                            {BEHAVIOR_TYPE_LABELS[b.actionType]}
                          </span>
                        </div>
                        <div className="gold-note-box text-xs leading-relaxed">
                          <strong>الملاحظة والسبب:</strong> {b.reason}
                        </div>
                        {b.adminInstructions && (
                          <div className="gold-note-box text-xs leading-relaxed">
                            <strong>تعليمات الإدارة:</strong> {b.adminInstructions}
                          </div>
                        )}
                        {b.actionType === 'suspension' && (
                          <p className="text-xs font-semibold text-red-700 dark:text-red-400 tabular-nums">
                            مدة الفصل: {b.suspensionDays} أيام ({formatArabicDate(b.suspensionStart)} - {formatArabicDate(b.suspensionEnd)})
                          </p>
                        )}
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="text-[11px] font-medium text-slate-600 dark:text-slate-300 flex items-center gap-2 tabular-nums">
                            <span>التاريخ: {formatArabicDate(b.recordedDate)}</span>
                            <span>·</span>
                            <span>المسؤول: {b.staffName}</span>
                          </div>
                          {user.role === 'system_admin' && (
                            confirmDeleteBehaviorId === b.id ? (
                              <span className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => handleDeleteBehavior(b.id)}
                                  className="rounded-lg bg-red-600 text-white px-2.5 py-1 text-[11px] font-bold"
                                >
                                  تأكيد الحذف
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteBehaviorId(null)}
                                  className="rounded-lg border border-slate-300 dark:border-slate-600 px-2 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200"
                                >
                                  تراجع
                                </button>
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteBehaviorId(b.id)}
                                className="inline-flex items-center gap-1 text-xs font-bold text-red-700 dark:text-red-400 hover:underline"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                                <span>حذف السجل</span>
                              </button>
                            )
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>
          ) : activeTab === 'accounts' ? (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h1 className="text-xl font-bold text-navy-900 dark:text-white">إدارة حسابات الطلبة وأولياء الأمور</h1>
                  <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
                    إنشاء الحسابات، تعديل بيانات الطلبة، إعادة تعيين كلمات المرور، ومعالجة طلبات الاستعادة
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={accountGradeFilter}
                    onChange={(e) => setAccountGradeFilter(e.target.value)}
                    aria-label="تصفية الطلبة حسب الصف"
                    className="rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 px-3 py-2 text-xs font-semibold"
                  >
                    <option value="all">جميع الصفوف</option>
                    {SCHOOL_GRADES.map((g) => (
                      <option key={g} value={g}>
                        {g}
                      </option>
                    ))}
                  </select>
                  <select
                    value={accountSectionFilter}
                    onChange={(e) => setAccountSectionFilter(e.target.value)}
                    aria-label="تصفية الطلبة حسب الشعبة"
                    className="rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 px-3 py-2 text-xs font-semibold"
                  >
                    <option value="all">جميع الشعب</option>
                    {SCHOOL_SECTIONS.map((sec) => (
                      <option key={sec} value={sec}>
                        شعبة {sec}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => {
                      setNewAccType('parent');
                      setShowCreateAccount(true);
                    }}
                    className="inline-flex items-center gap-2 rounded-xl bg-navy-900 dark:bg-gold-500 text-white dark:text-navy-950 px-4 py-2.5 text-xs font-bold"
                  >
                    <Plus className="h-4 w-4" />
                    <span>إنشاء حساب جديد</span>
                  </button>
                </div>
              </div>

              {/* Pending Password Reset Requests */}
              {passwordResets.filter((r) => r.status === 'pending').length > 0 && (
                <div className="gold-note-box p-5 space-y-3">
                  <h2 className="text-sm font-bold text-navy-900 dark:text-gold-300">
                    طلبات استعادة كلمة المرور قيد المعالجة
                  </h2>
                  <div className="divide-y divide-gold-500/30">
                    {passwordResets
                      .filter((r) => r.status === 'pending')
                      .map((r) => (
                        <div key={r.id} className="py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs">
                          <div>
                            <strong className="text-slate-900 dark:text-white">{r.fullName}</strong>
                            <span className="text-slate-700 dark:text-slate-200"> · {r.email}</span>
                            {r.studentName && <span className="text-slate-700 dark:text-slate-200"> · الطالب: {r.studentName}</span>}
                          </div>
                          <button
                            type="button"
                            onClick={() => setResetTarget({ userId: r.userId, name: r.fullName, email: r.email })}
                            className="rounded-lg bg-navy-900 dark:bg-gold-500 text-white dark:text-navy-950 px-3 py-1.5 font-bold"
                          >
                            إعادة تعيين كلمة المرور مباشرة
                          </button>
                        </div>
                      ))}
                  </div>
                </div>
              )}

              {/* Students & Parents Table */}
              <div className="rounded-2xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 overflow-x-auto">
                <table className="w-full text-right text-sm">
                  <thead className="bg-slate-100 dark:bg-slate-950 border-b border-slate-300 dark:border-slate-700 text-xs text-slate-700 dark:text-slate-200">
                    <tr>
                      <th className="py-3.5 px-4 font-bold">اسم الطالب الثلاثي</th>
                      <th className="py-3.5 px-4 font-bold">الصف والشعبة</th>
                      <th className="py-3.5 px-4 font-bold">ولي الأمر</th>
                      <th className="py-3.5 px-4 font-bold">الجوال / طريقة الدخول</th>
                      <th className="py-3.5 px-4 font-bold">الحالة</th>
                      <th className="py-3.5 px-4 font-bold">الإجراءات</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {students
                      .filter((s) => {
                        if (accountGradeFilter !== 'all' && s.grade !== accountGradeFilter) return false;
                        if (accountSectionFilter !== 'all' && s.section !== accountSectionFilter) return false;
                        return true;
                      })
                      .map((s) => {
                      const isLocked = Boolean(s.lockedUntil && new Date(s.lockedUntil + 'Z').getTime() > Date.now());
                      const hasRealEmail = s.parentEmail && !s.parentEmail.endsWith('@parent.alghad.local');
                      return (
                        <tr key={s.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                          <td className="py-3 px-4 font-bold text-navy-900 dark:text-white">{s.fullName}</td>
                          <td className="py-3 px-4 text-xs font-medium text-slate-700 dark:text-slate-200">
                            {s.grade} · {s.section}
                          </td>
                          <td className="py-3 px-4 text-xs font-medium text-slate-800 dark:text-slate-100">{s.parentName}</td>
                          <td className="py-3 px-4 text-xs text-slate-700 dark:text-slate-200">
                            <span className="block font-medium tabular-nums" dir="ltr">
                              {s.parentPhone || '—'}
                            </span>
                            <span className="text-[11px] text-emerald-700 dark:text-emerald-400 font-semibold">
                              {hasRealEmail ? `${s.parentEmail} · دخول بالاسم الثلاثي` : 'دخول مباشر بالاسم الثلاثي بدون كلمة مرور'}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-xs font-bold">
                            {isLocked ? (
                              <span className="text-red-700 dark:text-red-400">مقفل أمنياً</span>
                            ) : s.isActive ? (
                              <span className="text-emerald-700 dark:text-emerald-400">نشط</span>
                            ) : (
                              <span className="text-slate-600 dark:text-slate-400">معطل</span>
                            )}
                          </td>
                          <td className="py-3 px-4">
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => setEditStudent(s)}
                                title="تعديل البيانات"
                                className="p-2 rounded-lg border border-slate-300 dark:border-slate-600 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                              >
                                <Edit3 className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setResetTarget({
                                    userId: s.parentUserId,
                                    name: s.parentName || s.fullName,
                                    email: s.parentEmail || '',
                                  })
                                }
                                title="إعادة تعيين كلمة المرور"
                                className="p-2 rounded-lg border border-slate-300 dark:border-slate-600 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                              >
                                <KeyRound className="h-3.5 w-3.5" />
                              </button>
                              {isLocked && (
                                <button
                                  type="button"
                                  onClick={() => handleUnlockAccount(s.parentUserId)}
                                  title="فك القفل الأمني"
                                  className="p-2 rounded-lg border border-amber-400 text-amber-800 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/40"
                                >
                                  <Unlock className="h-3.5 w-3.5" />
                                </button>
                              )}
                              {user.role === 'system_admin' && (
                                confirmDeleteAccountUserId === s.parentUserId ? (
                                  <span className="inline-flex items-center gap-1">
                                    <button
                                      type="button"
                                      onClick={() => handleDeleteParentAccount(s.parentUserId)}
                                      className="rounded-lg bg-red-600 text-white px-2.5 py-1 text-[11px] font-bold"
                                    >
                                      تأكيد
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeleteAccountUserId(null)}
                                      className="rounded-lg border border-slate-300 dark:border-slate-600 px-2 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200"
                                    >
                                      تراجع
                                    </button>
                                  </span>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteAccountUserId(s.parentUserId)}
                                    title="حذف الطالب وولي الأمر (صلاحية الرئيس)"
                                    className="p-2 rounded-lg border border-red-300 dark:border-red-800 text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                )
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          ) : activeTab === 'staff' && user.role === 'system_admin' ? (() => {
            const pendingStaff = staffList.filter((s) => s.approvalStatus === 'pending');
            const limitReached = activeStaffCount >= maxStaffAccounts;
            return (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h1 className="text-xl font-bold text-navy-900 dark:text-white">
                    إدارة الموظفين وموافقات الرئيس
                  </h1>
                  <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
                    مراجعة طلبات دخول الإدارة والمدراء ومنح موافقة الرئيس بحد أقصى حسابان اثنان فقط للمدير والإدارة
                  </p>
                </div>
                <button
                  type="button"
                  disabled={limitReached}
                  onClick={() => {
                    setNewAccType('staff');
                    setShowCreateAccount(true);
                  }}
                  className="inline-flex items-center gap-2 rounded-xl bg-navy-900 dark:bg-gold-500 text-white dark:text-navy-950 px-4 py-2.5 text-xs font-bold disabled:opacity-50"
                >
                  <UserPlus className="h-4 w-4" />
                  <span>
                    {limitReached
                      ? `اكتمل الحد الأقصى للمديرين (${activeStaffCount}/${maxStaffAccounts})`
                      : 'إضافة واعتماد موظف إداري'}
                  </span>
                </button>
              </div>

              {/* Strict 2-Director Quota Banner */}
              <div className="gold-note-box p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div>
                  <strong className="text-navy-900 dark:text-gold-300 block text-sm mb-0.5">
                    حسابات المدير والإدارة النشطة والمعتمدة: {activeStaffCount} من أصل {maxStaffAccounts} كحد أقصى
                  </strong>
                  <p className="leading-relaxed">
                    {limitReached
                      ? 'تم بلوغ الحد الأقصى المسموح به (حسابان فقط). لتعيين مدير ثانٍ بديل يمكنك سحب الموافقة أو تعطيل أو حذف الحساب الإداري الثاني أولاً.'
                      : 'يتوفر مقعد إداري شاغر لإضافة أو اعتماد مدير/إداري واحد فقط بموافقتك.'}
                  </p>
                </div>
              </div>

              {/* Pending President Approval Requests */}
              <section className="gold-note-box p-5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-bold text-navy-900 dark:text-gold-300">
                    طلبات تسجيل دخول الإدارة والمدراء (بانتظار موافقة الرئيس)
                  </h2>
                  <span className="text-xs font-bold tabular-nums">
                    {pendingStaff.length} طلب معلق
                  </span>
                </div>

                {pendingStaff.length === 0 ? (
                  <p className="text-xs font-medium">
                    لا توجد طلبات اعتماد معلقة حالياً. أي طلب جديد للتسجيل كإدارة أو مدير سيظهر هنا فور إرساله ولن يتمكن من الدخول دون موافقتك.
                  </p>
                ) : (
                  <div className="divide-y divide-gold-500/30">
                    {pendingStaff.map((reqStaff) => (
                      <div
                        key={reqStaff.id}
                        className="py-3 first:pt-1 last:pb-1 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div className="space-y-0.5 text-xs">
                          <span className="block text-sm font-bold text-navy-900 dark:text-white">
                            {reqStaff.fullName}
                          </span>
                          <div className="flex flex-wrap items-center gap-2">
                            <span dir="ltr" className="font-mono">{reqStaff.email}</span>
                            {reqStaff.phone && (
                              <>
                                <span>·</span>
                                <span dir="ltr">{reqStaff.phone}</span>
                              </>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            disabled={limitReached}
                            onClick={() => handleStaffApproval(reqStaff, 'approved')}
                            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-3.5 py-2 text-xs font-bold disabled:opacity-50"
                          >
                            <CheckCircle2 className="h-4 w-4" />
                            <span>موافقة الرئيس</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleStaffApproval(reqStaff, 'rejected')}
                            className="inline-flex items-center gap-1.5 rounded-xl border border-red-400 text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/40 px-3.5 py-2 text-xs font-bold"
                          >
                            <XCircle className="h-4 w-4" />
                            <span>رفض</span>
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              <div className="rounded-2xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 overflow-x-auto">
                <table className="w-full text-right text-sm">
                  <thead className="bg-slate-100 dark:bg-slate-950 border-b border-slate-300 dark:border-slate-700 text-xs text-slate-700 dark:text-slate-200">
                    <tr>
                      <th className="py-3.5 px-4 font-bold">الاسم الكامل</th>
                      <th className="py-3.5 px-4 font-bold">البريد الإلكتروني</th>
                      <th className="py-3.5 px-4 font-bold">مستوى الصلاحية</th>
                      <th className="py-3.5 px-4 font-bold">الاعتماد والحالة</th>
                      <th className="py-3.5 px-4 font-bold">الإجراءات</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {staffList.map((st) => {
                      const approval = st.approvalStatus || 'approved';
                      const isSelfOrHead = st.id === user.id || st.role === 'system_admin';
                      return (
                      <tr key={st.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="py-3 px-4 font-bold text-navy-900 dark:text-white">{st.fullName}</td>
                        <td className="py-3 px-4 text-xs font-mono text-slate-700 dark:text-slate-200" dir="ltr">
                          {st.email}
                        </td>
                        <td className="py-3 px-4">
                          <select
                            value={st.role}
                            disabled={st.id === user.id}
                            onChange={(e) => handleToggleStaffRole(st, e.target.value as UserRole)}
                            className="rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-950 text-slate-900 dark:text-white px-2.5 py-1.5 text-xs font-semibold disabled:opacity-70"
                          >
                            <option value="school_admin">الإدارة المدرسية / المدير</option>
                            <option value="system_admin">الرئيس (صاحب جميع المسؤوليات)</option>
                          </select>
                        </td>
                        <td className="py-3 px-4 text-xs font-bold space-y-1">
                          <span
                            className={`block ${
                              approval === 'approved'
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : approval === 'pending'
                                  ? 'text-amber-700 dark:text-gold-300'
                                  : 'text-red-700 dark:text-red-400'
                            }`}
                          >
                            {APPROVAL_STATUS_LABELS[approval]}
                          </span>
                          <span className={`block text-[11px] ${st.isActive ? 'text-slate-600 dark:text-slate-300' : 'text-red-700 dark:text-red-400'}`}>
                            {st.isActive ? 'الحساب نشط' : 'الحساب معطل'}
                          </span>
                          {st.role === 'school_admin' && (
                            <span className="block text-[11px] text-navy-700 dark:text-sky-300">
                              {(st.requireLoginApproval ?? true)
                                ? 'موافقة الرئيس عند كل دخول'
                                : 'دخول مستمر حتى سحب الموافقة'}
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4">
                          <div className="flex flex-wrap items-center gap-3">
                            {st.role === 'school_admin' && approval !== 'approved' && (
                              <button
                                type="button"
                                disabled={limitReached}
                                onClick={() => handleStaffApproval(st, 'approved')}
                                className="text-xs font-bold text-emerald-700 dark:text-emerald-400 hover:underline disabled:opacity-50"
                              >
                                منح موافقة الدخول
                              </button>
                            )}
                            {st.role === 'school_admin' && approval === 'approved' && (
                              <button
                                type="button"
                                onClick={() => handleStaffApproval(st, 'pending')}
                                className="text-xs font-bold text-amber-700 dark:text-gold-300 hover:underline"
                              >
                                سحب الموافقة
                              </button>
                            )}
                            {st.role === 'school_admin' && (
                              <button
                                type="button"
                                onClick={() => handleToggleStaffLoginPolicy(st)}
                                className="text-xs font-bold text-navy-700 dark:text-sky-300 hover:underline"
                              >
                                {(st.requireLoginApproval ?? true)
                                  ? 'تبديل لدخول مستمر'
                                  : 'إلزام موافقة لكل دخول'}
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setEditStaff(st)}
                              className="text-xs font-bold text-slate-700 dark:text-slate-200 hover:underline"
                            >
                              تعديل البيانات
                            </button>
                            {st.lockedUntil && (
                              <button
                                type="button"
                                onClick={() => handleUnlockStaff(st.id)}
                                className="text-xs font-bold text-amber-700 dark:text-amber-300 hover:underline"
                              >
                                فك القفل
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() =>
                                setResetTarget({ userId: st.id, name: st.fullName, email: st.email })
                              }
                              className="text-xs font-bold text-navy-800 dark:text-gold-300 hover:underline"
                            >
                              إعادة تعيين كلمة المرور
                            </button>
                            {!isSelfOrHead && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => handleToggleStaffActive(st)}
                                  className={`text-xs font-bold hover:underline ${
                                    st.isActive
                                      ? 'text-amber-700 dark:text-amber-300'
                                      : 'text-emerald-700 dark:text-emerald-400'
                                  }`}
                                >
                                  {st.isActive ? 'تعطيل الحساب' : 'تفعيل الحساب'}
                                </button>
                                {confirmDeleteStaffId === st.id ? (
                                  <span className="inline-flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => handleDeleteStaff(st.id)}
                                      className="rounded-lg bg-red-600 text-white px-2.5 py-1 text-[11px] font-bold"
                                    >
                                      تأكيد الحذف
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeleteStaffId(null)}
                                      className="rounded-lg border border-slate-300 dark:border-slate-600 px-2 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200"
                                    >
                                      تراجع
                                    </button>
                                  </span>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteStaffId(st.id)}
                                    className="inline-flex items-center gap-1 text-xs font-bold text-red-700 dark:text-red-400 hover:underline"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                    <span>حذف</span>
                                  </button>
                                )}
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
            );
          })() : activeTab === 'notifications' ? (
            <div className="grid gap-8 lg:grid-cols-12">
              <section className="lg:col-span-5 rounded-2xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-6 h-fit">
                <h1 className="text-lg font-bold text-navy-900 dark:text-white">
                  إرسال الإشعارات الفردية والإعلانات العامة
                </h1>
                <p className="mt-1 text-xs font-medium text-slate-600 dark:text-slate-300">
                  تصل الرسائل فوراً إلى تطبيق ولي الأمر مع توثيق الوقت والتاريخ
                </p>

                <div className="mt-4 grid grid-cols-2 gap-1 rounded-xl bg-slate-200 dark:bg-slate-800 p-1">
                  <button
                    type="button"
                    onClick={() => setNotifScope('individual')}
                    className={`rounded-lg py-2 text-xs font-bold ${
                      notifScope === 'individual'
                        ? 'bg-white dark:bg-slate-900 text-navy-900 dark:text-gold-300 shadow-sm'
                        : 'text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    إشعار فردي لطالب
                  </button>
                  <button
                    type="button"
                    onClick={() => setNotifScope('broadcast')}
                    className={`rounded-lg py-2 text-xs font-bold ${
                      notifScope === 'broadcast'
                        ? 'bg-white dark:bg-slate-900 text-navy-900 dark:text-gold-300 shadow-sm'
                        : 'text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    إعلان مدرسي عام
                  </button>
                </div>

                <form onSubmit={handleSendNotification} className="mt-4 space-y-4">
                  {notifScope === 'individual' && (
                    <div>
                      <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1.5">اختيار الطالب *</label>
                      <select
                        value={notifStudentId}
                        onChange={(e) => setNotifStudentId(Number(e.target.value))}
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-950 text-slate-900 dark:text-white px-3.5 py-2.5 text-sm"
                      >
                        {students.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.fullName} ({s.parentName})
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  <div>
                    <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1.5">عنوان الإشعار أو الإعلان *</label>
                    <input
                      type="text"
                      required
                      value={notifTitle}
                      onChange={(e) => setNotifTitle(e.target.value)}
                      placeholder={
                        notifScope === 'broadcast'
                          ? 'مثال: إعلان بشأن مواعيد اختبارات منتصف الفصل'
                          : 'مثال: تنبيه بخصوص المستلزمات الدراسية'
                      }
                      className="w-full rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-950 text-slate-900 dark:text-white placeholder:text-slate-500 dark:placeholder:text-slate-400 px-3.5 py-2.5 text-sm"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1.5">نص الرسالة *</label>
                    <textarea
                      required
                      rows={4}
                      value={notifBody}
                      onChange={(e) => setNotifBody(e.target.value)}
                      placeholder="اكتب نص التنبيه أو الإعلان بالتفصيل..."
                      className="w-full rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-950 text-slate-900 dark:text-white placeholder:text-slate-500 dark:placeholder:text-slate-400 px-3.5 py-2.5 text-sm"
                    />
                  </div>

                  <button
                    type="submit"
                    className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-navy-900 dark:bg-gold-500 text-white dark:text-navy-950 py-3 text-sm font-bold min-h-[46px]"
                  >
                    <Send className="h-4 w-4" />
                    <span>{notifScope === 'broadcast' ? 'بث الإعلان لجميع أولياء الأمور' : 'إرسال الإشعار الفردي'}</span>
                  </button>
                </form>
              </section>

              <section className="lg:col-span-7 rounded-2xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-6">
                <div className="flex items-center justify-between mb-4">
                  <h2 className="text-lg font-bold text-navy-900 dark:text-white">
                    إشعارات الإدارة الواردة ({unreadCount} غير مقروء)
                  </h2>
                  {unreadCount > 0 && (
                    <button
                      type="button"
                      onClick={handleMarkAdminNotifsRead}
                      className="text-xs font-bold text-navy-800 dark:text-gold-300 hover:underline"
                    >
                      تحديد الكل كمقروء
                    </button>
                  )}
                </div>

                {adminNotifs.length === 0 ? (
                  <p className="py-10 text-center text-sm font-medium text-slate-600 dark:text-slate-300">لا توجد إشعارات إدارية واردة.</p>
                ) : (
                  <div className="divide-y divide-slate-200 dark:divide-slate-800">
                    {adminNotifs.map((n) => (
                      <div key={n.id} className="py-3.5 first:pt-0 last:pb-0 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className={`text-sm font-bold ${!n.isRead ? 'text-navy-900 dark:text-gold-300' : 'text-slate-800 dark:text-slate-100'}`}>
                            {n.title}
                          </span>
                          <div className="flex items-center gap-2">
                            <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300 tabular-nums">
                              {formatArabicDateTime(n.createdAt)}
                            </span>
                            {user.role === 'system_admin' && (
                              confirmDeleteNotifId === n.id ? (
                                <span className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteNotification(n.id)}
                                    className="rounded-md bg-red-600 text-white px-2 py-0.5 text-[11px] font-bold"
                                  >
                                    تأكيد
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteNotifId(null)}
                                    className="rounded-md border border-slate-300 dark:border-slate-600 px-1.5 py-0.5 text-[11px] text-slate-700 dark:text-slate-200"
                                  >
                                    تراجع
                                  </button>
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteNotifId(n.id)}
                                  title="حذف الإشعار (صلاحية الرئيس)"
                                  className="text-red-700 dark:text-red-400 hover:underline"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              )
                            )}
                          </div>
                        </div>
                        <div className="gold-note-box py-2 px-3 text-xs leading-relaxed">{n.body}</div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>
          ) : activeTab === 'archive' ? (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h1 className="text-xl font-bold text-navy-900 dark:text-white">
                    الأرشيف والتقارير القابلة للتصدير
                  </h1>
                  <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
                    تصدير التقارير بصيغة CSV متوافقة مع Excel، طباعة الإحصائيات، وسجل العمليات الإدارية الموثق
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <a
                    href="/api/admin/export/csv?type=attendance"
                    className="inline-flex items-center gap-1.5 rounded-xl bg-navy-900 text-white px-3.5 py-2 text-xs font-semibold hover:bg-navy-800"
                  >
                    <Download className="h-4 w-4" />
                    <span>تصدير الغيابات CSV</span>
                  </a>
                  <a
                    href="/api/admin/export/csv?type=leaves"
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 px-3.5 py-2 text-xs font-semibold"
                  >
                    <Download className="h-4 w-4" />
                    <span>تصدير الإجازات CSV</span>
                  </a>
                  <a
                    href="/api/admin/export/csv?type=behaviors"
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 px-3.5 py-2 text-xs font-semibold"
                  >
                    <Download className="h-4 w-4" />
                    <span>تصدير السلوكيات CSV</span>
                  </a>
                  <a
                    href="/api/admin/export/csv?type=students"
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 px-3.5 py-2 text-xs font-semibold"
                  >
                    <Download className="h-4 w-4" />
                    <span>تصدير الطلبة CSV</span>
                  </a>
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 px-3.5 py-2 text-xs font-semibold"
                  >
                    <Printer className="h-4 w-4" />
                    <span>طباعة</span>
                  </button>
                  {user.role === 'system_admin' && (
                    <a
                      href="/api/admin/backup"
                      className="inline-flex items-center gap-1.5 rounded-xl bg-gold-500 text-navy-950 px-3.5 py-2 text-xs font-bold hover:bg-gold-400"
                    >
                      <Database className="h-4 w-4" />
                      <span>نسخة احتياطية كاملة JSON</span>
                    </a>
                  )}
                </div>
              </div>

              {/* Audit Logs Table */}
              <div className="rounded-2xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 overflow-x-auto">
                <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-700 font-bold text-sm text-navy-900 dark:text-white">
                  سجل العمليات الإدارية والأمنية الموثق
                </div>
                <table className="w-full text-right text-xs">
                  <thead className="bg-slate-100 dark:bg-slate-950 border-b border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200">
                    <tr>
                      <th className="py-3 px-4 font-bold">المنفذ</th>
                      <th className="py-3 px-4 font-bold">الدور</th>
                      <th className="py-3 px-4 font-bold">العملية</th>
                      <th className="py-3 px-4 font-bold">التفاصيل</th>
                      <th className="py-3 px-4 font-bold">التاريخ والوقت</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {auditLogs.map((log) => (
                      <tr key={log.id}>
                        <td className="py-3 px-4 font-bold text-slate-900 dark:text-white">{log.actorName}</td>
                        <td className="py-3 px-4 font-medium text-slate-600 dark:text-slate-300">
                          {ROLE_LABELS[log.actorRole as UserRole] || log.actorRole}
                        </td>
                        <td className="py-3 px-4 font-mono font-semibold text-navy-800 dark:text-gold-300">{log.action}</td>
                        <td className="py-3 px-4 text-slate-700 dark:text-slate-200">{log.details}</td>
                        <td className="py-3 px-4 tabular-nums font-medium text-slate-600 dark:text-slate-300">
                          {formatArabicDateTime(log.createdAt)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            <UserGuidePanel audience="admin" />
          )}
        </main>
      </div>

      {/* Leave Decision Modal */}
      {decisionTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 backdrop-blur-sm p-4">
          <form
            onSubmit={handleLeaveDecisionSubmit}
            className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 p-6 space-y-4 shadow-xl"
          >
            <h3 className="text-lg font-bold text-navy-900 dark:text-white">
              {decisionTarget.decision === 'approved'
                ? 'تأكيد الموافقة على طلب الإجازة'
                : decisionTarget.decision === 'review_required'
                  ? 'تحويل الطلب إلى مراجعة الإدارة'
                  : 'رفض طلب الإجازة'}
            </h3>
            <p className="text-xs font-medium text-slate-700 dark:text-slate-200">
              الطالب: <strong>{decisionTarget.leave.studentName}</strong>
            </p>

            {decisionTarget.decision === 'rejected' && (
              <div>
                <label className="block text-xs font-bold mb-1.5 text-red-700 dark:text-red-400">
                  سبب الرفض (إجباري لولي الأمر) *
                </label>
                <textarea
                  required
                  rows={3}
                  value={rejectionReason}
                  onChange={(e) => setRejectionReason(e.target.value)}
                  placeholder="وضح سبب رفض طلب الإجازة..."
                  className="w-full rounded-xl border border-red-300 dark:border-red-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white placeholder:text-slate-500 dark:placeholder:text-slate-400 px-3.5 py-2.5 text-sm"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1.5">
                ملاحظة أو تعليمات الإدارة لولي الأمر (تظهر بإطار ذهبي)
              </label>
              <textarea
                rows={2}
                value={decisionNote}
                onChange={(e) => setDecisionNote(e.target.value)}
                placeholder="مثال: يرجى إحضار أصل التقرير الطبي عند عودة الطالب..."
                className="w-full rounded-xl border-[1.5px] border-gold-600 dark:border-gold-400 bg-[#FFFDF5] dark:bg-[#161F33] text-slate-900 dark:text-amber-50 placeholder:text-slate-500 dark:placeholder:text-amber-200/70 px-3.5 py-2.5 text-sm focus:outline-none"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDecisionTarget(null)}
                className="rounded-xl border border-slate-300 dark:border-slate-600 text-slate-800 dark:text-slate-100 px-4 py-2 text-xs font-semibold"
              >
                إلغاء
              </button>
              <button
                type="submit"
                className="rounded-xl bg-navy-900 dark:bg-gold-500 text-white dark:text-navy-950 px-5 py-2 text-xs font-bold"
              >
                حفظ وإشعار ولي الأمر
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Create Account Modal */}
      {showCreateAccount && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 backdrop-blur-sm p-4">
          <form
            onSubmit={handleCreateAccount}
            className="w-full max-w-lg rounded-2xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 p-6 space-y-4 shadow-xl max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-navy-900 dark:text-white">
                {newAccType === 'staff' ? 'إضافة حساب موظف إداري' : 'إنشاء حساب طالب وولي أمر جديد'}
              </h3>
              <button type="button" onClick={() => setShowCreateAccount(false)}>
                <X className="h-5 w-5 text-slate-600 dark:text-slate-300" />
              </button>
            </div>

            {newAccType === 'parent' ? (
              <>
                <div>
                  <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1">اسم الطالب الثلاثي *</label>
                  <input
                    type="text"
                    required
                    value={newStudentName}
                    onChange={(e) => setNewStudentName(e.target.value)}
                    placeholder="مثال: طارق فهد الزهراني"
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-950 text-slate-900 dark:text-white placeholder:text-slate-500 dark:placeholder:text-slate-400 px-3.5 py-2.5 text-sm"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1">الصف الدراسي *</label>
                    <select
                      required
                      value={newGrade}
                      onChange={(e) => setNewGrade(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-950 text-slate-900 dark:text-white px-3.5 py-2.5 text-sm"
                    >
                      {SCHOOL_GRADES.map((g) => (
                        <option key={g} value={g}>
                          {g}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1">الشعبة *</label>
                    <select
                      required
                      value={newSection}
                      onChange={(e) => setNewSection(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-950 text-slate-900 dark:text-white px-3.5 py-2.5 text-sm"
                    >
                      {SCHOOL_SECTIONS.map((sec) => (
                        <option key={sec} value={sec}>
                          شعبة {sec}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1">اسم ولي الأمر *</label>
                  <input
                    type="text"
                    required
                    value={newParentName}
                    onChange={(e) => setNewParentName(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-950 text-slate-900 dark:text-white px-3.5 py-2.5 text-sm"
                  />
                </div>
              </>
            ) : (
              <>
                <div>
                  <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1">اسم الموظف الكامل *</label>
                  <input
                    type="text"
                    required
                    value={newParentName}
                    onChange={(e) => setNewParentName(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-950 text-slate-900 dark:text-white px-3.5 py-2.5 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1">مستوى الصلاحية *</label>
                  <select
                    value={newStaffRole}
                    onChange={(e) => setNewStaffRole(e.target.value as 'school_admin' | 'system_admin')}
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-950 text-slate-900 dark:text-white px-3.5 py-2.5 text-sm"
                  >
                    <option value="school_admin">الإدارة المدرسية / المدير</option>
                    <option value="system_admin">الرئيس (صاحب جميع المسؤوليات)</option>
                  </select>
                </div>
              </>
            )}

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1">
                  {newAccType === 'staff' ? 'البريد الإلكتروني *' : 'البريد الإلكتروني (اختياري لولي الأمر)'}
                </label>
                <input
                  type="email"
                  required={newAccType === 'staff'}
                  dir="ltr"
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  placeholder={newAccType === 'parent' ? 'اختياري' : 'name@alghad.edu'}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-950 text-slate-900 dark:text-white placeholder:text-slate-500 dark:placeholder:text-slate-400 px-3.5 py-2.5 text-sm text-left"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1">رقم الجوال</label>
                <input
                  type="tel"
                  dir="ltr"
                  value={newPhone}
                  onChange={(e) => setNewPhone(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-950 text-slate-900 dark:text-white px-3.5 py-2.5 text-sm text-left"
                />
              </div>
            </div>
            {newAccType === 'parent' ? (
              <div className="gold-note-box text-xs leading-relaxed">
                <strong>ملاحظة تسجيل الدخول:</strong> يدخل ولي الأمر والطالب مباشرة باستخدام <strong>اسم الطالب الثلاثي فقط</strong> بدون كلمة مرور أو بريد إلكتروني.
              </div>
            ) : (
              <>
                <div className="gold-note-box text-xs leading-relaxed">
                  <strong>ملاحظة الاعتماد:</strong> إنشاء الحساب الإداري من هذه الشاشة يعتمد الموظف مباشرة بموافقة الرئيس (بحد أقصى حسابان للمدير والإدارة).
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1">
                    كلمة المرور الأولية (4 أحرف ورقمين بأي ترتيب) *
                  </label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    maxLength={6}
                    dir="ltr"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="مثال: ab12cd أو 12abcd"
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-950 text-slate-900 dark:text-white placeholder:text-slate-500 dark:placeholder:text-slate-400 px-3.5 py-2.5 text-sm text-left"
                  />
                </div>
              </>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowCreateAccount(false)}
                className="rounded-xl border border-slate-300 dark:border-slate-600 text-slate-800 dark:text-slate-100 px-4 py-2 text-xs font-semibold"
              >
                إلغاء
              </button>
              <button
                type="submit"
                className="rounded-xl bg-navy-900 dark:bg-gold-500 text-white dark:text-navy-950 px-5 py-2 text-xs font-bold"
              >
                إنشاء الحساب وحفظه
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Edit Student/Parent Modal */}
      {editStudent && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 backdrop-blur-sm p-4">
          <form
            onSubmit={handleEditStudentSubmit}
            className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 p-6 space-y-4 shadow-xl"
          >
            <h3 className="text-lg font-bold text-navy-900 dark:text-white">تعديل بيانات الطالب وولي الأمر</h3>
            <div>
              <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1">اسم الطالب الثلاثي *</label>
              <input
                type="text"
                required
                value={editStudent.fullName}
                onChange={(e) => setEditStudent({ ...editStudent, fullName: e.target.value })}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-950 text-slate-900 dark:text-white px-3.5 py-2.5 text-sm"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1">الصف الدراسي *</label>
                <select
                  required
                  value={editStudent.grade}
                  onChange={(e) => setEditStudent({ ...editStudent, grade: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-950 text-slate-900 dark:text-white px-3.5 py-2.5 text-sm"
                >
                  {SCHOOL_GRADES.map((g) => (
                    <option key={g} value={g}>
                      {g}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1">الشعبة *</label>
                <select
                  required
                  value={editStudent.section}
                  onChange={(e) => setEditStudent({ ...editStudent, section: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-950 text-slate-900 dark:text-white px-3.5 py-2.5 text-sm"
                >
                  {SCHOOL_SECTIONS.map((sec) => (
                    <option key={sec} value={sec}>
                      شعبة {sec}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1">اسم ولي الأمر</label>
              <input
                type="text"
                required
                value={editStudent.parentName || ''}
                onChange={(e) => setEditStudent({ ...editStudent, parentName: e.target.value })}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-950 text-slate-900 dark:text-white px-3.5 py-2.5 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1">رقم الجوال (اختياري)</label>
              <input
                type="tel"
                dir="ltr"
                value={editStudent.parentPhone || ''}
                onChange={(e) => setEditStudent({ ...editStudent, parentPhone: e.target.value })}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-950 text-slate-900 dark:text-white px-3.5 py-2.5 text-sm text-left"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1">البريد الإلكتروني (اختياري لولي الأمر)</label>
              <input
                type="email"
                dir="ltr"
                value={
                  editStudent.parentEmail && editStudent.parentEmail.endsWith('@parent.alghad.local')
                    ? ''
                    : editStudent.parentEmail || ''
                }
                onChange={(e) => setEditStudent({ ...editStudent, parentEmail: e.target.value })}
                placeholder="اختياري"
                className="w-full rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-950 text-slate-900 dark:text-white placeholder:text-slate-500 dark:placeholder:text-slate-400 px-3.5 py-2.5 text-sm text-left"
              />
            </div>
            <label className="flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-200">
              <input
                type="checkbox"
                checked={Boolean(editStudent.isActive)}
                onChange={(e) => setEditStudent({ ...editStudent, isActive: e.target.checked })}
              />
              <span>الحساب نشط ويسمح بتسجيل الدخول</span>
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditStudent(null)}
                className="rounded-xl border border-slate-300 dark:border-slate-600 text-slate-800 dark:text-slate-100 px-4 py-2 text-xs font-semibold"
              >
                إلغاء
              </button>
              <button
                type="submit"
                className="rounded-xl bg-navy-900 dark:bg-gold-500 text-white dark:text-navy-950 px-5 py-2 text-xs font-bold"
              >
                حفظ التعديلات
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Reset Password Modal */}
      {resetTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 backdrop-blur-sm p-4">
          <form
            onSubmit={handleResetPasswordSubmit}
            className="w-full max-w-sm rounded-2xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 p-6 space-y-4 shadow-xl"
          >
            <h3 className="text-lg font-bold text-navy-900 dark:text-white">إعادة تعيين كلمة المرور</h3>
            <p className="text-xs font-medium text-slate-700 dark:text-slate-200">
              الحساب: <strong>{resetTarget.name}</strong>{' '}
              {resetTarget.email && !resetTarget.email.endsWith('@parent.alghad.local')
                ? `(${resetTarget.email})`
                : '(حساب ولي أمر)'}
            </p>
            <div>
              <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1.5">
                كلمة المرور الجديدة (4 أحرف ورقمين بأي ترتيب) *
              </label>
              <input
                type="password"
                required
                minLength={6}
                maxLength={6}
                dir="ltr"
                value={resetNewPass}
                onChange={(e) => setResetNewPass(e.target.value)}
                placeholder="مثال: ab12cd أو 1a2bcd"
                className="w-full rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-950 text-slate-900 dark:text-white placeholder:text-slate-500 dark:placeholder:text-slate-400 px-3.5 py-2.5 text-sm text-left"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setResetTarget(null)}
                className="rounded-xl border border-slate-300 dark:border-slate-600 text-slate-800 dark:text-slate-100 px-4 py-2 text-xs font-semibold"
              >
                إلغاء
              </button>
              <button
                type="submit"
                className="rounded-xl bg-navy-900 dark:bg-gold-500 text-white dark:text-navy-950 px-5 py-2 text-xs font-bold"
              >
                تحديث كلمة المرور
              </button>
            </div>
          </form>
        </div>
      )}
      {/* Edit Staff Modal (President exclusive) */}
      {editStaff && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 backdrop-blur-sm p-4">
          <form
            onSubmit={handleEditStaffSubmit}
            className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 p-6 space-y-4 shadow-xl"
          >
            <h3 className="text-lg font-bold text-navy-900 dark:text-white">
              تعديل بيانات الحساب الإداري
            </h3>
            <div>
              <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1">الاسم الكامل *</label>
              <input
                type="text"
                required
                value={editStaff.fullName}
                onChange={(e) => setEditStaff({ ...editStaff, fullName: e.target.value })}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-950 text-slate-900 dark:text-white px-3.5 py-2.5 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1">البريد الإلكتروني *</label>
              <input
                type="email"
                required
                dir="ltr"
                value={editStaff.email}
                onChange={(e) => setEditStaff({ ...editStaff, email: e.target.value })}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-950 text-slate-900 dark:text-white px-3.5 py-2.5 text-sm text-left"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1">رقم الجوال (اختياري)</label>
              <input
                type="tel"
                dir="ltr"
                value={editStaff.phone || ''}
                onChange={(e) => setEditStaff({ ...editStaff, phone: e.target.value })}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-950 text-slate-900 dark:text-white px-3.5 py-2.5 text-sm text-left"
              />
            </div>
            {editStaff.role === 'school_admin' && (
              <label className="flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-200">
                <input
                  type="checkbox"
                  checked={editStaff.requireLoginApproval ?? true}
                  onChange={(e) =>
                    setEditStaff({ ...editStaff, requireLoginApproval: e.target.checked })
                  }
                />
                <span>إلزام موافقة الرئيس عند كل تسجيل دخول لهذا الحساب</span>
              </label>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditStaff(null)}
                className="rounded-xl border border-slate-300 dark:border-slate-600 text-slate-800 dark:text-slate-100 px-4 py-2 text-xs font-semibold"
              >
                إلغاء
              </button>
              <button
                type="submit"
                className="rounded-xl bg-navy-900 dark:bg-gold-500 text-white dark:text-navy-950 px-5 py-2 text-xs font-bold"
              >
                حفظ التعديلات
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
