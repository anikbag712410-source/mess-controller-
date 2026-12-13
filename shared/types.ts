export type UserRole = 'student' | 'manager' | 'secretary';

export type HostelName = 'Hostel 1' | 'Hostel 2' | 'Ladies Hostel';

export type FineCategory =
  | 'Late meal cancellation'
  | 'Food wastage'
  | 'Mess rule violations'
  | 'Other violations';

export type FineApprovalStatus = 'pending_approval' | 'approved' | 'rejected' | 'waived';

export type FinePaymentStatus = 'Pending' | 'Paid' | 'Partially Paid' | 'Waived';

export interface MessUser {
  id: string;
  name: string;
  role: UserRole;
  hostel: HostelName | 'Mess Secretary Office';
  room?: string;
  department?: string;
  wing?: 'Boys' | 'Girls';
  expiresAtLabel?: string;
  active: boolean;
}

export interface DailyMenu {
  date: string; // YYYY-MM-DD in IST
  lunchMenu: string;
  dinnerMenu: string;
}

export interface StudentMealToggle {
  studentId: string;
  date: string; // YYYY-MM-DD in IST
  lunch: boolean;
  dinner: boolean;
  secretaryOverride?: boolean;
  overrideReason?: string;
  updatedAt: string;
}

export interface FineRecord {
  id: string;
  studentId: string;
  studentName: string;
  hostel: HostelName;
  category: FineCategory;
  reason: string;
  amount: number;
  paidAmount: number;
  dateLabel: string;
  createdAt: string;
  managerId: string;
  reportedBy: string;
  approvalStatus: FineApprovalStatus;
  paymentStatus: FinePaymentStatus;
  reviewedBy?: string;
  reviewNote?: string;
}

export interface FinePayment {
  id: string;
  fineId: string;
  studentUid: string;
  studentId: string;
  studentName: string;
  amount: number;
  paymentRef: string;
  method: 'UPI' | 'Hostel Challan' | 'Cash';
  recordedByUid: string;
  createdAt: string;
}

export interface Announcement {
  id: string;
  title: string;
  dateLabel: string;
  body: string;
  author: string;
  createdAt: string;
  priority: 'normal' | 'urgent';
}

export interface ManagerRotationSlot {
  rotationId: string;
  slotId: string;
  monthKey: string; // YYYY-MM
  monthLabel: string;
  gender: 'male' | 'female';
  wing: 'Boys' | 'Girls';
  hostel: HostelName;
  managerId: string;
  managerName: string;
  studentRefId: string;
  startDate: string;
  endDate: string;
  expiresAtLabel: string;
  active: boolean;
}

export interface AuditLogEntry {
  id: string;
  action: string;
  targetCollection: string;
  targetId: string;
  actorUid: string;
  actorName: string;
  actorRole: UserRole;
  details: string;
  createdAt: string;
}

export interface MessRulesConfig {
  lunchCutoffHour: number; // 22 (10 PM)
  lunchCutoffMinute: number; // 30 (10:30 PM)
  dinnerCutoffHour: number; // 16 (4:00 PM)
  dinnerCutoffMinute: number; // 0 (4:00 PM)
  wastageFineDefault: number;
  monthlyMessBaseFee: number;
  perMealRate: number;
}

export interface IstClockStatus {
  isoUtc: string;
  istDateStr: string; // YYYY-MM-DD
  tomorrowDateStr: string; // YYYY-MM-DD
  formattedFull: string;
  formattedTimeShort: string;
  lunchCardDateStr: string;
  lunchCardDateBadge: string;
  lunchLocked: boolean;
  lunchCutoffLabel: string;
  dinnerCardDateStr: string;
  dinnerCardDateBadge: string;
  dinnerLocked: boolean;
  dinnerCutoffLabel: string;
  nextCutoffTitle: string;
  nextCutoffSubtitle: string;
  countdownSeconds: number;
}
