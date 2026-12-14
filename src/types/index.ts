export type UserRole = 'system_admin' | 'school_admin' | 'parent';

export type LeaveType = 'sick' | 'emergency' | 'family' | 'other';
export type LeaveStatus = 'pending' | 'approved' | 'review_required' | 'rejected';

export type BehaviorActionType = 'parent_summons' | 'suspension' | 'misconduct';

export type AttendanceStatus = 'present' | 'absent_unexcused' | 'absent_excused' | 'late';

export const SCHOOL_GRADES = ['الأول متوسط', 'الثاني متوسط', 'الثالث متوسط'] as const;
export const SCHOOL_SECTIONS = ['ألف', 'باء', 'جيم'] as const;

export type ApprovalStatus = 'approved' | 'pending' | 'rejected';

export type NotificationType =
  | 'leave_approved'
  | 'leave_review'
  | 'leave_rejected'
  | 'leave_submitted'
  | 'parent_summons'
  | 'suspension'
  | 'misconduct'
  | 'absence_alert'
  | 'late_alert'
  | 'general_alert'
  | 'announcement'
  | 'password_reset_request'
  | 'staff_approval_request';

export interface UserAccount {
  id: number;
  email: string;
  role: UserRole;
  approvalStatus?: ApprovalStatus;
  requireLoginApproval?: boolean;
  fullName: string;
  phone: string | null;
  isActive: boolean;
  failedAttempts: number;
  lockedUntil: string | null;
  createdAt: string;
}

export interface StudentProfile {
  id: number;
  fullName: string;
  grade: string;
  section: string;
  avatarUrl: string | null;
  parentUserId: number;
  parentName?: string;
  parentEmail?: string;
  parentPhone?: string | null;
  isActive?: boolean;
  lockedUntil?: string | null;
  createdAt: string;
}

export interface LeaveRequest {
  id: number;
  studentId: number;
  studentName: string;
  studentGrade?: string;
  studentSection?: string;
  parentUserId: number;
  parentName?: string;
  leaveType: LeaveType;
  reason: string;
  startDate: string;
  endDate: string;
  attachmentId: number | null;
  attachmentName: string | null;
  attachmentMime: string | null;
  status: LeaveStatus;
  adminNote: string | null;
  rejectionReason: string | null;
  reviewedByName: string | null;
  reviewedAt: string | null;
  createdAt: string;
}

export interface BehaviorRecord {
  id: number;
  studentId: number;
  studentName: string;
  studentGrade?: string;
  studentSection?: string;
  actionType: BehaviorActionType;
  reason: string;
  suspensionDays: number | null;
  suspensionStart: string | null;
  suspensionEnd: string | null;
  adminInstructions: string | null;
  recordedDate: string;
  staffName: string;
  createdAt: string;
}

export interface NotificationItem {
  id: number;
  recipientUserId: number;
  studentId: number | null;
  studentName?: string | null;
  type: NotificationType;
  title: string;
  body: string;
  targetSection: string;
  relatedId: number | null;
  isRead: boolean;
  createdAt: string;
}

export interface PasswordResetItem {
  id: number;
  userId: number;
  email: string;
  fullName: string;
  studentName: string | null;
  status: 'pending' | 'completed' | 'expired';
  expiresAt: string;
  createdAt: string;
}

export interface AuditLogItem {
  id: number;
  actorUserId: number | null;
  actorName: string;
  actorRole: string;
  action: string;
  targetType: string;
  targetId: string | null;
  details: string;
  createdAt: string;
}

export interface AttendanceRecord {
  id: number;
  studentId: number;
  studentName: string;
  studentGrade?: string;
  studentSection?: string;
  attendanceDate: string;
  status: AttendanceStatus;
  excuseSource: string | null;
  leaveRequestId: number | null;
  notes: string | null;
  recordedByName: string;
  createdAt: string;
}

export interface AttendanceSummary {
  totalDays: number;
  presentDays: number;
  absentUnexcusedDays: number;
  absentExcusedDays: number;
  lateDays: number;
  attendanceRate: number;
}

export interface AdminOverviewStats {
  totalStudents: number;
  totalAccounts: number;
  pendingLeaves: number;
  approvedLeaves: number;
  reviewRequiredLeaves: number;
  totalSummons: number;
  totalMisconducts: number;
  totalSuspensions: number;
  todayAbsences: number;
  totalUnexcusedAbsences: number;
}

export const LEAVE_TYPE_LABELS: Record<LeaveType, string> = {
  sick: 'إجازة مرضية',
  emergency: 'إجازة اضطرارية',
  family: 'إجازة عائلية',
  other: 'إجازة لأسباب أخرى',
};

export const LEAVE_STATUS_LABELS: Record<LeaveStatus, string> = {
  pending: 'قيد الانتظار',
  approved: 'تمت الموافقة',
  review_required: 'يرجى مراجعة الإدارة',
  rejected: 'مرفوض',
};

export const BEHAVIOR_TYPE_LABELS: Record<BehaviorActionType, string> = {
  parent_summons: 'استدعاء ولي أمر',
  suspension: 'فصل الطالب',
  misconduct: 'سوء سلوك الطالب',
};

export const ROLE_LABELS: Record<UserRole, string> = {
  system_admin: 'الرئيس (صاحب جميع المسؤوليات)',
  school_admin: 'الإدارة المدرسية / المدير',
  parent: 'ولي الأمر والطالب',
};

export const APPROVAL_STATUS_LABELS: Record<ApprovalStatus, string> = {
  approved: 'معتمد بموافقة الرئيس',
  pending: 'بانتظار موافقة الرئيس',
  rejected: 'مرفوض من الرئيس',
};

export const ATTENDANCE_STATUS_LABELS: Record<AttendanceStatus, string> = {
  present: 'حاضر',
  absent_unexcused: 'غياب بدون عذر',
  absent_excused: 'غياب بعذر',
  late: 'تأخر صباحي',
};

export const NOTIFICATION_TYPE_LABELS: Record<NotificationType, string> = {
  leave_approved: 'قبول طلب الإجازة',
  leave_review: 'طلب مراجعة الإدارة',
  leave_rejected: 'رفض طلب الإجازة',
  leave_submitted: 'طلب إجازة جديد',
  parent_summons: 'استدعاء ولي أمر',
  suspension: 'قرار فصل الطالب',
  misconduct: 'ملاحظة سلوكية',
  absence_alert: 'إشعار غياب طالب',
  late_alert: 'إشعار تأخر صباحي',
  general_alert: 'تنبيه خاص',
  announcement: 'إعلان مدرسي عام',
  password_reset_request: 'طلب استعادة كلمة المرور',
  staff_approval_request: 'طلب موافقة حساب إداري',
};
