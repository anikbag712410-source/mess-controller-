import { useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import type {
  Announcement,
  AuditLogEntry,
  FineApprovalStatus,
  FinePayment,
  HostelName,
  IstClockStatus,
  ManagerRotationSlot,
  MessRulesConfig,
} from '../../shared/types.ts';
import { format12Hour } from '../lib/istClock.ts';
import type {
  FirestoreFineRecord,
  FirestoreMealRecord,
  FirestoreUserProfile,
  NotificationItem,
  StudentRecordItem,
} from '../services/messFirestore.ts';
import { NotificationsModal } from './NotificationsModal.tsx';

type SecretaryTab = 'approvals' | 'rotation' | 'notices' | 'rules';

interface SecretaryDashboardProps {
  profile: FirestoreUserProfile;
  ist: IstClockStatus;
  rules: MessRulesConfig;
  roster: StudentRecordItem[];
  mealRecords: FirestoreMealRecord[];
  fines: FirestoreFineRecord[];
  finePayments: FinePayment[];
  announcements: Announcement[];
  rotations: ManagerRotationSlot[];
  auditLogs: AuditLogEntry[];
  notifications: NotificationItem[];
  onReviewFine: (params: {
    fine: FirestoreFineRecord;
    decision: 'approved' | 'rejected' | 'waived';
    modifiedAmount?: number;
    reviewNote?: string;
  }) => Promise<void>;
  onRecordPayment: (params: {
    fine: FirestoreFineRecord;
    amount: number;
    paymentRef: string;
    method: FinePayment['method'];
  }) => Promise<void>;
  onUpdateRotation: (params: {
    slot: ManagerRotationSlot;
    newStudent?: StudentRecordItem;
    active?: boolean;
  }) => Promise<void>;
  onRotateNextMonth: (params: {
    nextMonthKey: string;
    nextMonthLabel: string;
    nextEndDate: string;
    nextExpiresLabel: string;
    appointments: Record<'ROT-B1' | 'ROT-B2' | 'ROT-G1' | 'ROT-G2', StudentRecordItem>;
  }) => Promise<void>;
  onOverrideMeal: (params: {
    student: StudentRecordItem;
    dateStr: string;
    lunch: boolean;
    dinner: boolean;
    reason: string;
  }) => Promise<void>;
  onPublishAnnouncement: (title: string, body: string, priority: 'normal' | 'urgent') => Promise<void>;
  onDeleteAnnouncement: (id: string) => Promise<void>;
  onSaveRules: (rules: MessRulesConfig) => Promise<void>;
  onMarkNotificationRead: (id: string) => Promise<void>;
  onMarkAllNotificationsRead: () => Promise<void>;
  onSignOut: () => Promise<void>;
}

function computeNextMonthDefaults(currentMonthKey: string) {
  const [yStr, mStr] = currentMonthKey.split('-');
  let y = Number(yStr) || 2026;
  let m = (Number(mStr) || 12) + 1;
  if (m > 12) {
    m = 1;
    y += 1;
  }
  const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const mm = String(m).padStart(2, '0');
  const monthKey = `${y}-${mm}`;
  const monthLabel = `${monthNames[m - 1]} ${y}`;
  return {
    monthKey,
    monthLabel,
    endDate: `${monthKey}-${String(lastDay).padStart(2, '0')}`,
    expiresLabel: `${lastDay} ${monthLabel} • 11:59 PM IST`,
  };
}

export function SecretaryDashboard({
  profile,
  ist,
  rules,
  roster,
  mealRecords,
  fines,
  finePayments,
  announcements,
  rotations,
  auditLogs,
  notifications,
  onReviewFine,
  onRecordPayment,
  onUpdateRotation,
  onRotateNextMonth,
  onOverrideMeal,
  onPublishAnnouncement,
  onDeleteAnnouncement,
  onSaveRules,
  onMarkNotificationRead,
  onMarkAllNotificationsRead,
  onSignOut,
}: SecretaryDashboardProps) {
  const [activeTab, setActiveTab] = useState<SecretaryTab>('approvals');
  const [notifOpen, setNotifOpen] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [fineFilter, setFineFilter] = useState<'all' | FineApprovalStatus>('all');
  const [editedAmounts, setEditedAmounts] = useState<Record<string, string>>({});
  const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({});

  // Payment reconciliation state
  const [reconcileFineId, setReconcileFineId] = useState<string | null>(null);
  const [reconcileAmt, setReconcileAmt] = useState('');
  const [reconcileRef, setReconcileRef] = useState('');
  const [reconcileMethod, setReconcileMethod] = useState<FinePayment['method']>('UPI');

  // Next month rotation state
  const activeRotations = useMemo(() => rotations.filter((r) => r.active), [rotations]);
  const historicalRotations = useMemo(() => rotations.filter((r) => !r.active), [rotations]);
  const activeMonthKey = activeRotations[0]?.monthKey || ist.istDateStr.slice(0, 7);
  const nextDefaults = useMemo(() => computeNextMonthDefaults(activeMonthKey), [activeMonthKey]);

  const boysRoster = useMemo(
    () => roster.filter((s) => s.gender === 'male' || s.hostel === 'Hostel 1' || s.hostel === 'Hostel 2'),
    [roster],
  );
  const girlsRoster = useMemo(
    () => roster.filter((s) => s.gender === 'female' || s.hostel === 'Ladies Hostel'),
    [roster],
  );
  const [nextB1, setNextB1] = useState(boysRoster[0]?.studentId || 'BCKV-AG-23018');
  const [nextB2, setNextB2] = useState(boysRoster[1]?.studentId || boysRoster[0]?.studentId || 'BCKV-AG-23055');
  const [nextG1, setNextG1] = useState(girlsRoster[0]?.studentId || 'BCKV-HT-23007');
  const [nextG2, setNextG2] = useState(girlsRoster[1]?.studentId || girlsRoster[0]?.studentId || 'BCKV-HT-23022');
  const [rotatingMonth, setRotatingMonth] = useState(false);

  // Announcement form
  const [annTitle, setAnnTitle] = useState('');
  const [annBody, setAnnBody] = useState('');
  const [annPriority, setAnnPriority] = useState<'normal' | 'urgent'>('urgent');
  const [publishing, setPublishing] = useState(false);

  // Rules form
  const [lunchHour, setLunchHour] = useState(String(rules.lunchCutoffHour));
  const [lunchMinute, setLunchMinute] = useState(String(rules.lunchCutoffMinute));
  const [dinnerHour, setDinnerHour] = useState(String(rules.dinnerCutoffHour));
  const [dinnerMinute, setDinnerMinute] = useState(String(rules.dinnerCutoffMinute));
  const [defaultFine, setDefaultFine] = useState(String(rules.wastageFineDefault));
  const [baseFee, setBaseFee] = useState(String(rules.monthlyMessBaseFee));
  const [mealRate, setMealRate] = useState(String(rules.perMealRate));
  const [savingRules, setSavingRules] = useState(false);

  // Secretary meal override form
  const [overrideStudentId, setOverrideStudentId] = useState(roster[0]?.studentId || 'BCKV-AG-23041');
  const [overrideDate, setOverrideDate] = useState(ist.istDateStr);
  const [overrideLunch, setOverrideLunch] = useState(false);
  const [overrideDinner, setOverrideDinner] = useState(false);
  const [overrideReason, setOverrideReason] = useState('');
  const [savingOverride, setSavingOverride] = useState(false);

  const unreadCount = notifications.filter((n) => !n.read).length;

  const pendingApprovals = useMemo(
    () => fines.filter((f) => f.approvalStatus === 'pending_approval'),
    [fines],
  );
  const unpaidTotal = useMemo(
    () =>
      fines
        .filter((f) => f.approvalStatus === 'approved' && f.paymentStatus !== 'Paid' && f.paymentStatus !== 'Waived')
        .reduce((sum, f) => sum + Math.max(0, f.amount - f.paidAmount), 0),
    [fines],
  );
  const paidTotal = useMemo(
    () => finePayments.reduce((sum, p) => sum + p.amount, 0),
    [finePayments],
  );

  const monthPrefix = ist.istDateStr.slice(0, 7);
  const monthlyMealTotals = useMemo(() => {
    const byHostel: Record<HostelName, number> = {
      'Hostel 1': 0,
      'Hostel 2': 0,
      'Ladies Hostel': 0,
    };
    let total = 0;
    for (const m of mealRecords) {
      if (m.date.startsWith(monthPrefix) && m.date <= ist.istDateStr) {
        const c = (m.lunch ? 1 : 0) + (m.dinner ? 1 : 0);
        total += c;
        if (byHostel[m.hostel] !== undefined) {
          byHostel[m.hostel] += c;
        }
      }
    }
    return { total, byHostel };
  }, [mealRecords, monthPrefix, ist.istDateStr]);

  const filteredFines = useMemo(() => {
    if (fineFilter === 'all') return fines;
    return fines.filter((f) => f.approvalStatus === fineFilter);
  }, [fines, fineFilter]);

  const handleReview = async (
    fine: FirestoreFineRecord,
    decision: 'approved' | 'rejected' | 'waived',
  ) => {
    setBusyId(fine.id);
    try {
      const parsedAmount = Number(editedAmounts[fine.id]);
      await onReviewFine({
        fine,
        decision,
        modifiedAmount: !Number.isNaN(parsedAmount) && parsedAmount >= 10 ? parsedAmount : fine.amount,
        reviewNote: reviewNotes[fine.id],
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleReconcileSubmit = async (fine: FirestoreFineRecord) => {
    const remaining = Math.max(1, fine.amount - fine.paidAmount);
    const amt = Math.min(remaining, Math.max(1, Number(reconcileAmt) || remaining));
    setBusyId(fine.id);
    try {
      await onRecordPayment({
        fine,
        amount: amt,
        paymentRef: reconcileRef || `SEC-REC-${Date.now().toString().slice(-6)}`,
        method: reconcileMethod,
      });
      setReconcileFineId(null);
      setReconcileAmt('');
      setReconcileRef('');
    } finally {
      setBusyId(null);
    }
  };

  const handleActivateNextMonth = async () => {
    const b1 = roster.find((s) => s.studentId === nextB1) || boysRoster[0];
    const b2 = roster.find((s) => s.studentId === nextB2) || boysRoster[1] || boysRoster[0];
    const g1 = roster.find((s) => s.studentId === nextG1) || girlsRoster[0];
    const g2 = roster.find((s) => s.studentId === nextG2) || girlsRoster[1] || girlsRoster[0];
    if (!b1 || !b2 || !g1 || !g2) return;
    setRotatingMonth(true);
    try {
      await onRotateNextMonth({
        nextMonthKey: nextDefaults.monthKey,
        nextMonthLabel: nextDefaults.monthLabel,
        nextEndDate: nextDefaults.endDate,
        nextExpiresLabel: nextDefaults.expiresLabel,
        appointments: {
          'ROT-B1': b1,
          'ROT-B2': b2,
          'ROT-G1': g1,
          'ROT-G2': g2,
        },
      });
    } finally {
      setRotatingMonth(false);
    }
  };

  const handleOverrideSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const stu = roster.find((s) => s.studentId === overrideStudentId) || roster[0];
    if (!stu || !overrideReason.trim()) return;
    setSavingOverride(true);
    try {
      await onOverrideMeal({
        student: stu,
        dateStr: overrideDate,
        lunch: overrideLunch,
        dinner: overrideDinner,
        reason: overrideReason.trim(),
      });
      setOverrideReason('');
    } finally {
      setSavingOverride(false);
    }
  };

  const handlePublish = async (e: FormEvent) => {
    e.preventDefault();
    if (!annTitle.trim() || !annBody.trim()) return;
    setPublishing(true);
    try {
      await onPublishAnnouncement(annTitle, annBody, annPriority);
      setAnnTitle('');
      setAnnBody('');
    } finally {
      setPublishing(false);
    }
  };

  const handleRulesSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSavingRules(true);
    try {
      await onSaveRules({
        lunchCutoffHour: Math.min(23, Math.max(0, Number(lunchHour) || 22)),
        lunchCutoffMinute: Math.min(59, Math.max(0, Number(lunchMinute) || 30)),
        dinnerCutoffHour: Math.min(23, Math.max(0, Number(dinnerHour) || 16)),
        dinnerCutoffMinute: Math.min(59, Math.max(0, Number(dinnerMinute) || 0)),
        wastageFineDefault: Math.max(10, Number(defaultFine) || 150),
        monthlyMessBaseFee: Math.max(500, Number(baseFee) || 2100),
        perMealRate: Math.max(20, Number(mealRate) || 62),
      });
    } finally {
      setSavingRules(false);
    }
  };

  const exportFinesReportCsv = () => {
    const header =
      'Fine ID,Student ID,Student Name,Hostel,Category,Amount,Paid,Date,Approval,Payment Status,Manager ID,Reviewed By\n';
    const rows = fines
      .map(
        (f) =>
          `${f.id},${f.studentId},"${f.studentName}",${f.hostel},"${f.category}",${f.amount},${f.paidAmount},${f.dateLabel},${f.approvalStatus},${f.paymentStatus},${f.managerId},"${f.reviewedBy || ''}"`,
      )
      .join('\n');
    const blob = new Blob([header + rows], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `BCKV_Secretary_Fines_${ist.istDateStr}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="min-h-screen flex flex-col bg-light-surface text-light-on-surface pb-24">
      {/* Top Role Header */}
      <header className="sticky top-0 z-20 bg-gradient-to-r from-light-primary via-light-primary-container to-light-secondary header-3d text-light-on-primary px-gutter-lg py-gutter-md">
        <div className="max-w-5xl mx-auto w-full flex items-center justify-between gap-gutter-sm">
          <div className="flex items-center gap-gutter-sm min-w-0">
            <div className="w-9 h-9 rounded-md bg-gradient-to-br from-light-secondary to-light-on-secondary-container icon-3d flex items-center justify-center text-light-on-secondary shrink-0">
              <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                admin_panel_settings
              </span>
            </div>
            <div className="min-w-0">
              <h1 className="font-title text-title-md text-light-on-primary leading-tight truncate">
                {profile.name}
              </h1>
              <p className="font-mono text-mono-sm text-light-on-primary-container tabular-nums truncate">
                {profile.portalId} • Secretary Authority
              </p>
            </div>
          </div>

          <div className="flex items-center gap-gutter-sm shrink-0">
            <button
              type="button"
              aria-label="Notifications"
              onClick={() => setNotifOpen(true)}
              className="relative inline-flex items-center justify-center w-10 h-10 rounded-full bg-light-primary text-light-on-primary hover:bg-light-tertiary transition-colors"
            >
              <span className="material-symbols-outlined text-title-md">notifications</span>
              {unreadCount > 0 && (
                <span className="absolute top-2 right-2 w-2 h-2 rounded-full bg-light-secondary-container" />
              )}
            </button>
            <button
              type="button"
              aria-label="Sign out"
              onClick={() => void onSignOut()}
              className="inline-flex items-center gap-1.5 px-3 h-10 rounded-full bg-light-primary text-light-on-primary-container hover:bg-light-tertiary font-label text-label-sm transition-colors whitespace-nowrap"
            >
              <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                logout
              </span>
              <span className="hidden sm:inline">Sign Out</span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 w-full max-w-5xl mx-auto px-gutter-lg py-gutter-md flex flex-col gap-gutter-md">
        {/* Authority Status Banner */}
        <section className="bg-gradient-to-r from-light-primary-container via-light-primary to-light-secondary card-3d text-light-on-primary rounded-md p-gutter-md flex items-center justify-between gap-gutter-sm">
          <div className="flex items-center gap-gutter-sm">
            <span
              className="material-symbols-outlined text-light-secondary-container text-headline-lg-mobile"
              aria-hidden="true"
            >
              verified_user
            </span>
            <div>
              <p className="font-label text-label-sm text-light-on-primary-container">
                SECRETARY ADMIN CONSOLE • BCKV BURDWAN
              </p>
              <p className="font-body text-body-sm text-light-on-primary">
                {pendingApprovals.length} fine{' '}
                {pendingApprovals.length === 1 ? 'report' : 'reports'} awaiting review •{' '}
                {activeRotations.length} active rotation managers
              </p>
            </div>
          </div>
          <div className="text-right shrink-0">
            <span className="font-mono text-mono-sm text-light-secondary-container tabular-nums">
              {ist.formattedTimeShort}
            </span>
            <p className="font-label text-label-sm text-light-on-primary-container">SERVER IST</p>
          </div>
        </section>

        {/* TAB 1: APPROVALS & AUDIT */}
        {activeTab === 'approvals' && (
          <>
            <section className="grid grid-cols-2 sm:grid-cols-4 gap-gutter-sm items-stretch">
              <article className="bg-gradient-to-b from-light-surface-container-lowest to-light-surface-container-low card-3d border border-light-outline-variant rounded-md p-gutter-md flex flex-col justify-between gap-1">
                <span className="font-label text-label-sm text-light-on-surface-variant">
                  PENDING REVIEW
                </span>
                <span className="font-headline text-headline-lg-mobile text-warning tabular-nums">
                  {pendingApprovals.length}
                </span>
                <span className="font-body text-body-sm text-light-on-surface-variant">
                  Manager reports
                </span>
              </article>

              <article className="bg-gradient-to-b from-light-surface-container-lowest to-light-surface-container-low card-3d border border-light-outline-variant rounded-md p-gutter-md flex flex-col justify-between gap-1">
                <span className="font-label text-label-sm text-light-on-surface-variant">
                  UNPAID DUES
                </span>
                <span className="font-headline text-headline-lg-mobile text-light-primary tabular-nums">
                  ₹{unpaidTotal}
                </span>
                <span className="font-body text-body-sm text-light-on-surface-variant">
                  Approved balance
                </span>
              </article>

              <article className="bg-gradient-to-b from-light-surface-container-lowest to-light-surface-container-low card-3d border border-light-outline-variant rounded-md p-gutter-md flex flex-col justify-between gap-1">
                <span className="font-label text-label-sm text-light-on-surface-variant">
                  COLLECTED
                </span>
                <span className="font-headline text-headline-lg-mobile text-light-secondary tabular-nums">
                  ₹{paidTotal}
                </span>
                <span className="font-body text-body-sm text-light-on-surface-variant">
                  {finePayments.length} receipts
                </span>
              </article>

              <article className="bg-gradient-to-b from-light-surface-container-lowest to-light-surface-container-low card-3d border border-light-outline-variant rounded-md p-gutter-md flex flex-col justify-between gap-1">
                <span className="font-label text-label-sm text-light-on-surface-variant">
                  MONTH MEALS
                </span>
                <span className="font-headline text-headline-lg-mobile text-light-primary tabular-nums">
                  {monthlyMealTotals.total}
                </span>
                <span className="font-body text-body-sm text-light-on-surface-variant">
                  Logged servings
                </span>
              </article>
            </section>

            {/* Pending Approval Queue */}
            <section className="flex flex-col gap-gutter-sm">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-headline text-headline-md text-light-primary">
                  Fine Approval Queue
                </h2>
                <button
                  type="button"
                  onClick={exportFinesReportCsv}
                  className="min-h-[38px] px-3 py-1.5 rounded bg-light-primary text-light-on-primary font-label text-label-sm btn-3d-navy inline-flex items-center gap-1"
                >
                  <span className="material-symbols-outlined text-body-md" aria-hidden="true">
                    download
                  </span>
                  <span>Export Ledger CSV</span>
                </button>
              </div>

              {pendingApprovals.length === 0 ? (
                <div className="bg-light-surface-container-lowest card-3d border border-light-outline-variant rounded-md p-6 text-center">
                  <p className="font-body text-body-md text-light-on-surface-variant">
                    All manager fine reports have been reviewed.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-gutter-sm">
                  {pendingApprovals.map((fine) => (
                    <article
                      key={fine.id}
                      className="bg-gradient-to-b from-light-surface-container-lowest to-light-surface-container-low card-3d border border-light-outline-variant rounded-md p-gutter-md flex flex-col justify-between gap-gutter-md"
                    >
                      <div className="flex flex-col gap-2">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <h3 className="font-label text-label-lg text-light-primary">
                              {fine.studentName} ({fine.studentId})
                            </h3>
                            <p className="font-body text-body-sm text-light-on-surface-variant">
                              {fine.hostel} • {fine.dateLabel}
                            </p>
                          </div>
                          <span className="font-mono text-headline-md text-warning tabular-nums">
                            ₹{fine.amount}
                          </span>
                        </div>
                        <p className="font-body text-body-sm text-light-on-surface">
                          <strong>{fine.category}:</strong> {fine.reason}
                        </p>
                        <p className="font-body text-body-sm text-light-on-surface-variant">
                          Reported by {fine.reportedByName}
                        </p>

                        <div className="grid grid-cols-2 gap-gutter-xs pt-2 border-t border-light-outline-variant">
                          <input
                            type="number"
                            min={10}
                            max={5000}
                            value={editedAmounts[fine.id] ?? String(fine.amount)}
                            onChange={(e) =>
                              setEditedAmounts((prev) => ({ ...prev, [fine.id]: e.target.value }))
                            }
                            aria-label="Modify fine amount"
                            className="px-2.5 py-1.5 rounded border border-light-outline-variant bg-light-surface-container-lowest font-mono text-mono-sm"
                          />
                          <input
                            type="text"
                            value={reviewNotes[fine.id] ?? ''}
                            onChange={(e) =>
                              setReviewNotes((prev) => ({ ...prev, [fine.id]: e.target.value }))
                            }
                            placeholder="Secretary review note..."
                            className="px-2.5 py-1.5 rounded border border-light-outline-variant bg-light-surface-container-lowest font-body text-body-sm"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-3 gap-gutter-xs">
                        <button
                          type="button"
                          disabled={busyId === fine.id}
                          onClick={() => void handleReview(fine, 'approved')}
                          className="min-h-[40px] py-2 px-2 rounded bg-gradient-to-b from-light-secondary to-light-on-secondary-container btn-3d-green text-light-on-secondary font-label text-label-sm"
                        >
                          {busyId === fine.id ? '...' : 'Approve'}
                        </button>
                        <button
                          type="button"
                          disabled={busyId === fine.id}
                          onClick={() => void handleReview(fine, 'waived')}
                          className="min-h-[40px] py-2 px-2 rounded border border-light-outline-variant bg-gradient-to-b from-light-surface-container-lowest to-light-surface-container-low btn-3d-white text-light-primary font-label text-label-sm"
                        >
                          Waive
                        </button>
                        <button
                          type="button"
                          disabled={busyId === fine.id}
                          onClick={() => void handleReview(fine, 'rejected')}
                          className="min-h-[40px] py-2 px-2 rounded bg-light-error-container text-light-on-error-container font-label text-label-sm"
                        >
                          Reject
                        </button>
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </section>

            {/* Complete Fine Ledger + Payment Reconciliation */}
            <section className="flex flex-col gap-gutter-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-headline text-headline-md text-light-primary">
                  Complete Fine Ledger &amp; Payment Reconciliation
                </h2>
                <div className="flex flex-wrap items-center gap-1 p-1 bg-light-surface-container rounded-md border border-light-outline-variant">
                  {(
                    [
                      { id: 'all', label: 'All' },
                      { id: 'pending_approval', label: 'In Review' },
                      { id: 'approved', label: 'Approved' },
                      { id: 'waived', label: 'Waived' },
                      { id: 'rejected', label: 'Rejected' },
                    ] as const
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setFineFilter(f.id)}
                      className={`min-h-[34px] px-2.5 py-1 rounded font-label text-label-sm ${
                        fineFilter === f.id
                          ? 'bg-light-primary text-light-on-primary'
                          : 'text-light-on-surface-variant'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="bg-light-surface-container-lowest card-3d border border-light-outline-variant rounded-md overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-light-surface-container-low border-b border-light-outline-variant">
                        <th className="px-gutter-md py-gutter-sm font-label text-label-sm text-light-on-surface-variant">
                          Student
                        </th>
                        <th className="px-gutter-md py-gutter-sm font-label text-label-sm text-light-on-surface-variant">
                          Category
                        </th>
                        <th className="px-gutter-md py-gutter-sm font-label text-label-sm text-light-on-surface-variant">
                          Status
                        </th>
                        <th className="px-gutter-md py-gutter-sm font-label text-label-sm text-light-on-surface-variant text-right">
                          Amount / Paid
                        </th>
                        <th className="px-gutter-md py-gutter-sm font-label text-label-sm text-light-on-surface-variant text-right">
                          Action
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredFines.map((f) => {
                        const remaining = Math.max(0, f.amount - f.paidAmount);
                        return (
                          <tr
                            key={f.id}
                            className="border-b border-light-outline-variant last:border-b-0 hover:bg-light-surface-container-low"
                          >
                            <td className="px-gutter-md py-gutter-sm">
                              <p className="font-label text-label-lg text-light-primary">
                                {f.studentName}
                              </p>
                              <p className="font-mono text-mono-sm text-light-on-surface-variant">
                                {f.studentId} • {f.hostel}
                              </p>
                            </td>
                            <td className="px-gutter-md py-gutter-sm">
                              <p className="font-body text-body-sm text-light-on-surface">
                                {f.category}
                              </p>
                              <p className="font-body text-body-sm text-light-on-surface-variant">
                                {f.dateLabel}
                              </p>
                            </td>
                            <td className="px-gutter-md py-gutter-sm">
                              <span
                                className={`px-2 py-0.5 rounded-full font-label text-label-sm ${
                                  f.paymentStatus === 'Paid'
                                    ? 'bg-light-secondary-container text-light-on-secondary-container'
                                    : f.approvalStatus === 'waived' || f.approvalStatus === 'rejected'
                                      ? 'bg-light-surface-container-high text-light-on-surface-variant'
                                      : 'bg-warning-container text-on-warning-container'
                                }`}
                              >
                                {f.approvalStatus.toUpperCase()} • {f.paymentStatus.toUpperCase()}
                              </span>
                            </td>
                            <td className="px-gutter-md py-gutter-sm font-mono text-mono-sm text-right tabular-nums">
                              ₹{f.amount} (Paid ₹{f.paidAmount})
                            </td>
                            <td className="px-gutter-md py-gutter-sm text-right">
                              {f.approvalStatus === 'approved' && remaining > 0 ? (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setReconcileFineId(f.id);
                                    setReconcileAmt(String(remaining));
                                  }}
                                  className="px-2.5 py-1 rounded bg-light-primary text-light-on-primary font-label text-label-sm"
                                >
                                  Record Payment
                                </button>
                              ) : (
                                <span className="font-body text-body-sm text-light-on-surface-variant">
                                  —
                                </span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              {reconcileFineId && (
                <div className="bg-light-surface-container-lowest card-3d border border-light-outline-variant rounded-md p-gutter-md flex flex-col gap-gutter-sm">
                  <p className="font-label text-label-lg text-light-primary">
                    Record Official Fine Payment ({reconcileFineId})
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-gutter-sm">
                    <input
                      type="number"
                      min={1}
                      value={reconcileAmt}
                      onChange={(e) => setReconcileAmt(e.target.value)}
                      placeholder="Amount (₹)"
                      className="px-3 py-2 rounded border border-light-outline-variant bg-light-surface-container-lowest font-mono text-mono-sm"
                    />
                    <select
                      value={reconcileMethod}
                      onChange={(e) => setReconcileMethod(e.target.value as FinePayment['method'])}
                      className="px-3 py-2 rounded border border-light-outline-variant bg-light-surface-container-lowest font-body text-body-sm"
                    >
                      <option value="UPI">UPI</option>
                      <option value="Hostel Challan">Hostel Challan</option>
                      <option value="Cash">Cash</option>
                    </select>
                    <input
                      type="text"
                      value={reconcileRef}
                      onChange={(e) => setReconcileRef(e.target.value)}
                      placeholder="Receipt / UPI Ref"
                      className="px-3 py-2 rounded border border-light-outline-variant bg-light-surface-container-lowest font-mono text-mono-sm"
                    />
                    <div className="flex gap-gutter-xs">
                      <button
                        type="button"
                        onClick={() => {
                          const f = fines.find((x) => x.id === reconcileFineId);
                          if (f) void handleReconcileSubmit(f);
                        }}
                        className="flex-1 min-h-[38px] px-3 py-1.5 rounded bg-gradient-to-b from-light-secondary to-light-on-secondary-container btn-3d-green text-light-on-secondary font-label text-label-sm"
                      >
                        Confirm
                      </button>
                      <button
                        type="button"
                        onClick={() => setReconcileFineId(null)}
                        className="min-h-[38px] px-3 py-1.5 rounded border border-light-outline-variant font-label text-label-sm"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </section>
          </>
        )}

        {/* TAB 2: FOUR-MANAGER MONTHLY ROTATION (2 BOYS & 2 GIRLS) */}
        {activeTab === 'rotation' && (
          <section className="flex flex-col gap-gutter-lg">
            <div>
              <h2 className="font-headline text-headline-md text-light-primary">
                Monthly Four-Manager Rotation (2 Boys &amp; 2 Girls)
              </h2>
              <p className="font-body text-body-sm text-light-on-surface-variant">
                Manage the active 2 Boys Mess Managers (Hostel 1 &amp; 2) and 2 Girls Mess Managers
                (Ladies Hostel) or activate the next month&apos;s cohort while preserving history.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-gutter-md">
              {activeRotations.map((slot) => {
                const eligibleStudents = roster.filter((s) =>
                  slot.gender === 'female' ? s.gender === 'female' : s.gender === 'male',
                );

                return (
                  <article
                    key={slot.rotationId}
                    className="bg-gradient-to-b from-light-surface-container-lowest to-light-surface-container-low card-3d border border-light-outline-variant rounded-md p-gutter-md flex flex-col gap-gutter-sm"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="font-label text-label-sm text-light-secondary uppercase">
                          {slot.wing} Wing • {slot.hostel} ({slot.gender})
                        </span>
                        <h3 className="font-headline text-headline-md text-light-primary">
                          {slot.managerName}
                        </h3>
                        <p className="font-mono text-mono-sm text-light-on-surface-variant">
                          ID: {slot.managerId} • Student: {slot.studentRefId}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void onUpdateRotation({ slot, active: !slot.active })}
                        className={`px-3 py-1 rounded-full font-label text-label-sm ${
                          slot.active
                            ? 'bg-light-secondary-container text-light-on-secondary-container'
                            : 'bg-light-error-container text-light-on-error-container'
                        }`}
                      >
                        {slot.active ? 'ACTIVE' : 'EXPIRED'}
                      </button>
                    </div>

                    <p className="font-body text-body-sm text-light-on-surface-variant">
                      Term: {slot.monthLabel} • Expires: {slot.expiresAtLabel}
                    </p>

                    <label className="flex flex-col gap-1 pt-gutter-xs border-t border-light-outline-variant">
                      <span className="font-label text-label-sm text-light-on-surface">
                        Reassign Manager ({slot.gender === 'female' ? 'Female' : 'Male'} Roster)
                      </span>
                      <select
                        value={slot.studentRefId}
                        onChange={(e) => {
                          const nextStudent = roster.find((s) => s.studentId === e.target.value);
                          if (nextStudent) {
                            void onUpdateRotation({ slot, newStudent: nextStudent, active: true });
                          }
                        }}
                        className="px-3 py-2 rounded border border-light-outline-variant bg-light-surface-container-lowest font-body text-body-sm"
                      >
                        {eligibleStudents.map((s) => (
                          <option key={s.studentId} value={s.studentId}>
                            {s.name} ({s.studentId} • {s.hostel})
                          </option>
                        ))}
                      </select>
                    </label>
                  </article>
                );
              })}
            </div>

            {/* Activate Next Month Cohort */}
            <div className="bg-light-surface-container-lowest card-3d border border-light-outline-variant rounded-md p-gutter-lg flex flex-col gap-gutter-md">
              <div>
                <h3 className="font-headline text-headline-md text-light-primary">
                  Activate Next Monthly Rotation ({nextDefaults.monthLabel})
                </h3>
                <p className="font-body text-body-sm text-light-on-surface-variant">
                  Expires previous month manager permissions and activates 2 male + 2 female
                  managers while keeping historical logs intact.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-gutter-sm">
                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-sm">Boys Hostel 1 (Male #1)</span>
                  <select
                    value={nextB1}
                    onChange={(e) => setNextB1(e.target.value)}
                    className="px-2.5 py-2 rounded border border-light-outline-variant bg-light-surface-container-lowest font-body text-body-sm"
                  >
                    {boysRoster.map((s) => (
                      <option key={s.studentId} value={s.studentId}>
                        {s.name} ({s.studentId})
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-sm">Boys Hostel 2 (Male #2)</span>
                  <select
                    value={nextB2}
                    onChange={(e) => setNextB2(e.target.value)}
                    className="px-2.5 py-2 rounded border border-light-outline-variant bg-light-surface-container-lowest font-body text-body-sm"
                  >
                    {boysRoster.map((s) => (
                      <option key={s.studentId} value={s.studentId}>
                        {s.name} ({s.studentId})
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-sm">Ladies Hostel (Female #1)</span>
                  <select
                    value={nextG1}
                    onChange={(e) => setNextG1(e.target.value)}
                    className="px-2.5 py-2 rounded border border-light-outline-variant bg-light-surface-container-lowest font-body text-body-sm"
                  >
                    {girlsRoster.map((s) => (
                      <option key={s.studentId} value={s.studentId}>
                        {s.name} ({s.studentId})
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-sm">Ladies Hostel (Female #2)</span>
                  <select
                    value={nextG2}
                    onChange={(e) => setNextG2(e.target.value)}
                    className="px-2.5 py-2 rounded border border-light-outline-variant bg-light-surface-container-lowest font-body text-body-sm"
                  >
                    {girlsRoster.map((s) => (
                      <option key={s.studentId} value={s.studentId}>
                        {s.name} ({s.studentId})
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <button
                type="button"
                disabled={rotatingMonth}
                onClick={() => void handleActivateNextMonth()}
                className="self-start min-h-[44px] px-5 py-2.5 rounded bg-gradient-to-b from-light-primary-container to-light-primary btn-3d-navy text-light-on-primary font-label text-label-lg"
              >
                {rotatingMonth
                  ? 'Activating Cohort...'
                  : `Rotate & Activate ${nextDefaults.monthLabel} Cohort`}
              </button>
            </div>

            {historicalRotations.length > 0 && (
              <div className="flex flex-col gap-gutter-sm">
                <h3 className="font-headline text-headline-md text-light-primary">
                  Previous Management Records (Preserved)
                </h3>
                <div className="bg-light-surface-container-lowest card-3d border border-light-outline-variant rounded-md overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="bg-light-surface-container-low border-b border-light-outline-variant">
                          <th className="px-gutter-md py-gutter-sm font-label text-label-sm">Month</th>
                          <th className="px-gutter-md py-gutter-sm font-label text-label-sm">Wing / Hostel</th>
                          <th className="px-gutter-md py-gutter-sm font-label text-label-sm">Manager</th>
                          <th className="px-gutter-md py-gutter-sm font-label text-label-sm">Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {historicalRotations.map((hr) => (
                          <tr key={hr.rotationId} className="border-b border-light-outline-variant last:border-b-0">
                            <td className="px-gutter-md py-gutter-sm font-mono text-mono-sm">{hr.monthLabel}</td>
                            <td className="px-gutter-md py-gutter-sm font-body text-body-sm">
                              {hr.wing} • {hr.hostel}
                            </td>
                            <td className="px-gutter-md py-gutter-sm font-body text-body-sm">
                              {hr.managerName} ({hr.studentRefId})
                            </td>
                            <td className="px-gutter-md py-gutter-sm font-label text-label-sm text-light-on-surface-variant">
                              EXPIRED
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}
          </section>
        )}

        {/* TAB 3: ANNOUNCEMENTS */}
        {activeTab === 'notices' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-gutter-lg items-start">
            <form
              onSubmit={handlePublish}
              className="lg:col-span-5 bg-gradient-to-b from-light-surface-container-lowest to-light-surface-container-low card-3d border border-light-outline-variant rounded-md p-gutter-lg flex flex-col gap-gutter-md"
            >
              <h2 className="font-headline text-headline-md text-light-primary">
                Publish Official Notice
              </h2>

              <label className="flex flex-col gap-1">
                <span className="font-label text-label-lg text-light-on-surface">Headline</span>
                <input
                  type="text"
                  required
                  value={annTitle}
                  onChange={(e) => setAnnTitle(e.target.value)}
                  placeholder="e.g. January Mess Manager Rotation"
                  className="px-3 py-2.5 rounded border border-light-outline-variant bg-light-surface-container-lowest font-body text-body-md"
                />
              </label>

              <label className="flex flex-col gap-1">
                <span className="font-label text-label-lg text-light-on-surface">Priority</span>
                <select
                  value={annPriority}
                  onChange={(e) => setAnnPriority(e.target.value as 'normal' | 'urgent')}
                  className="px-3 py-2.5 rounded border border-light-outline-variant bg-light-surface-container-lowest font-body text-body-md"
                >
                  <option value="urgent">Urgent Institutional Notice</option>
                  <option value="normal">Standard Notice</option>
                </select>
              </label>

              <label className="flex flex-col gap-1">
                <span className="font-label text-label-lg text-light-on-surface">Body</span>
                <textarea
                  rows={4}
                  required
                  value={annBody}
                  onChange={(e) => setAnnBody(e.target.value)}
                  placeholder="Write official notice to all hostel boarders and mess managers..."
                  className="px-3 py-2 rounded border border-light-outline-variant bg-light-surface-container-lowest font-body text-body-sm"
                />
              </label>

              <button
                type="submit"
                disabled={publishing}
                className="w-full min-h-[48px] py-2.5 px-4 rounded bg-gradient-to-b from-light-primary-container to-light-primary btn-3d-navy text-light-on-primary font-label text-label-lg"
              >
                {publishing ? 'Publishing...' : 'Broadcast Announcement'}
              </button>
            </form>

            <section className="lg:col-span-7 flex flex-col gap-gutter-sm">
              <h2 className="font-headline text-headline-md text-light-primary">
                Published Notices
              </h2>
              {announcements.map((ann) => (
                <article
                  key={ann.id}
                  className="bg-light-surface-container-lowest card-3d border border-light-outline-variant rounded-md p-gutter-md flex items-start justify-between gap-gutter-sm"
                >
                  <div className="flex flex-col gap-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-label text-label-lg text-light-primary">{ann.title}</span>
                      <span className="font-body text-body-sm text-light-on-surface-variant">
                        {ann.dateLabel}
                      </span>
                    </div>
                    <p className="font-body text-body-sm text-light-on-surface-variant">{ann.body}</p>
                    <p className="font-body text-body-sm text-light-on-surface-variant">
                      By {ann.author}
                    </p>
                  </div>
                  <button
                    type="button"
                    aria-label={`Delete ${ann.title}`}
                    onClick={() => void onDeleteAnnouncement(ann.id)}
                    className="w-9 h-9 rounded flex items-center justify-center text-light-error hover:bg-light-error-container shrink-0"
                  >
                    <span className="material-symbols-outlined text-title-md">delete</span>
                  </button>
                </article>
              ))}
            </section>
          </div>
        )}

        {/* TAB 4: RULES, SECRETARY MEAL OVERRIDE & AUDIT LOGS */}
        {activeTab === 'rules' && (
          <div className="flex flex-col gap-gutter-lg">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-gutter-lg items-start">
              {/* Rules Form */}
              <form
                onSubmit={handleRulesSubmit}
                className="lg:col-span-6 bg-gradient-to-b from-light-surface-container-lowest to-light-surface-container-low card-3d border border-light-outline-variant rounded-md p-gutter-lg flex flex-col gap-gutter-md"
              >
                <div>
                  <h2 className="font-headline text-headline-md text-light-primary">
                    IST Cutoff &amp; Mess Tariff Rules
                  </h2>
                  <p className="font-body text-body-sm text-light-on-surface-variant">
                    Current cutoffs: Lunch {format12Hour(rules.lunchCutoffHour, rules.lunchCutoffMinute)}{' '}
                    (Prev Day) • Dinner {format12Hour(rules.dinnerCutoffHour, rules.dinnerCutoffMinute)}{' '}
                    (Same Day)
                  </p>
                </div>

                <div className="grid grid-cols-2 gap-gutter-sm">
                  <label className="flex flex-col gap-1">
                    <span className="font-label text-label-sm text-light-on-surface">
                      Lunch Cutoff Hr (0–23)
                    </span>
                    <input
                      type="number"
                      min={0}
                      max={23}
                      value={lunchHour}
                      onChange={(e) => setLunchHour(e.target.value)}
                      className="px-3 py-2 rounded border border-light-outline-variant bg-light-surface-container-lowest font-mono text-mono-sm"
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="font-label text-label-sm text-light-on-surface">
                      Lunch Cutoff Min
                    </span>
                    <input
                      type="number"
                      min={0}
                      max={59}
                      value={lunchMinute}
                      onChange={(e) => setLunchMinute(e.target.value)}
                      className="px-3 py-2 rounded border border-light-outline-variant bg-light-surface-container-lowest font-mono text-mono-sm"
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="font-label text-label-sm text-light-on-surface">
                      Dinner Cutoff Hr (0–23)
                    </span>
                    <input
                      type="number"
                      min={0}
                      max={23}
                      value={dinnerHour}
                      onChange={(e) => setDinnerHour(e.target.value)}
                      className="px-3 py-2 rounded border border-light-outline-variant bg-light-surface-container-lowest font-mono text-mono-sm"
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="font-label text-label-sm text-light-on-surface">
                      Dinner Cutoff Min
                    </span>
                    <input
                      type="number"
                      min={0}
                      max={59}
                      value={dinnerMinute}
                      onChange={(e) => setDinnerMinute(e.target.value)}
                      className="px-3 py-2 rounded border border-light-outline-variant bg-light-surface-container-lowest font-mono text-mono-sm"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-3 gap-gutter-sm">
                  <label className="flex flex-col gap-1">
                    <span className="font-label text-label-sm text-light-on-surface">
                      Default Fine (₹)
                    </span>
                    <input
                      type="number"
                      min={10}
                      value={defaultFine}
                      onChange={(e) => setDefaultFine(e.target.value)}
                      className="px-3 py-2 rounded border border-light-outline-variant bg-light-surface-container-lowest font-mono text-mono-sm"
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="font-label text-label-sm text-light-on-surface">
                      Base Fee (₹)
                    </span>
                    <input
                      type="number"
                      min={500}
                      value={baseFee}
                      onChange={(e) => setBaseFee(e.target.value)}
                      className="px-3 py-2 rounded border border-light-outline-variant bg-light-surface-container-lowest font-mono text-mono-sm"
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="font-label text-label-sm text-light-on-surface">
                      Per Meal (₹)
                    </span>
                    <input
                      type="number"
                      min={20}
                      value={mealRate}
                      onChange={(e) => setMealRate(e.target.value)}
                      className="px-3 py-2 rounded border border-light-outline-variant bg-light-surface-container-lowest font-mono text-mono-sm"
                    />
                  </label>
                </div>

                <button
                  type="submit"
                  disabled={savingRules}
                  className="w-full min-h-[48px] py-2.5 px-4 rounded bg-gradient-to-b from-light-secondary to-light-on-secondary-container btn-3d-green text-light-on-secondary font-label text-label-lg"
                >
                  {savingRules ? 'Saving Rules...' : 'Save Institutional Rules'}
                </button>
              </form>

              {/* Authorized Secretary Meal Override */}
              <form
                onSubmit={handleOverrideSubmit}
                className="lg:col-span-6 bg-gradient-to-b from-light-surface-container-lowest to-light-surface-container-low card-3d border border-light-outline-variant rounded-md p-gutter-lg flex flex-col gap-gutter-md"
              >
                <div>
                  <h2 className="font-headline text-headline-md text-light-primary">
                    Secretary Meal Override (Post-Cutoff)
                  </h2>
                  <p className="font-body text-body-sm text-light-on-surface-variant">
                    Authorized override for locked meal dates. Recorded permanently in audit_logs.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-sm">
                  <label className="flex flex-col gap-1">
                    <span className="font-label text-label-sm">Student</span>
                    <select
                      value={overrideStudentId}
                      onChange={(e) => setOverrideStudentId(e.target.value)}
                      className="px-3 py-2 rounded border border-light-outline-variant bg-light-surface-container-lowest font-body text-body-sm"
                    >
                      {roster.map((s) => (
                        <option key={s.studentId} value={s.studentId}>
                          {s.name} ({s.studentId})
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="font-label text-label-sm">Date (IST)</span>
                    <input
                      type="date"
                      required
                      value={overrideDate}
                      onChange={(e) => setOverrideDate(e.target.value)}
                      className="px-3 py-2 rounded border border-light-outline-variant bg-light-surface-container-lowest font-mono text-mono-sm"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-2 gap-gutter-sm">
                  <label className="flex items-center gap-2 p-2.5 rounded border border-light-outline-variant bg-light-surface-container-lowest cursor-pointer">
                    <input
                      type="checkbox"
                      checked={overrideLunch}
                      onChange={(e) => setOverrideLunch(e.target.checked)}
                    />
                    <span className="font-label text-label-sm">Lunch ON</span>
                  </label>
                  <label className="flex items-center gap-2 p-2.5 rounded border border-light-outline-variant bg-light-surface-container-lowest cursor-pointer">
                    <input
                      type="checkbox"
                      checked={overrideDinner}
                      onChange={(e) => setOverrideDinner(e.target.checked)}
                    />
                    <span className="font-label text-label-sm">Dinner ON</span>
                  </label>
                </div>

                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-sm">Mandatory Override Reason</span>
                  <input
                    type="text"
                    required
                    value={overrideReason}
                    onChange={(e) => setOverrideReason(e.target.value)}
                    placeholder="e.g. Emergency medical leave / academic field trip"
                    className="px-3 py-2 rounded border border-light-outline-variant bg-light-surface-container-lowest font-body text-body-sm"
                  />
                </label>

                <button
                  type="submit"
                  disabled={savingOverride}
                  className="w-full min-h-[48px] py-2.5 px-4 rounded bg-gradient-to-b from-light-primary-container to-light-primary btn-3d-navy text-light-on-primary font-label text-label-lg"
                >
                  {savingOverride ? 'Applying Override...' : 'Apply Secretary Override'}
                </button>
              </form>
            </div>

            {/* Hostel Summary + Audit Logs */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-gutter-lg items-start">
              <section className="lg:col-span-5 bg-light-surface-container-lowest card-3d border border-light-outline-variant rounded-md p-gutter-lg flex flex-col gap-gutter-md">
                <h2 className="font-headline text-headline-md text-light-primary">
                  Hostel-Wise Monthly Meal Summary
                </h2>
                <div className="flex flex-col gap-gutter-sm">
                  {(['Hostel 1', 'Hostel 2', 'Ladies Hostel'] as HostelName[]).map((h) => {
                    const meals = monthlyMealTotals.byHostel[h];
                    return (
                      <div
                        key={h}
                        className="flex items-center justify-between p-gutter-md rounded border border-light-outline-variant bg-light-surface-container-low"
                      >
                        <div>
                          <p className="font-label text-label-lg text-light-primary">{h}</p>
                          <p className="font-body text-body-sm text-light-on-surface-variant">
                            {roster.filter((s) => s.hostel === h).length} registered boarders
                          </p>
                        </div>
                        <div className="text-right">
                          <p className="font-mono text-mono-md text-light-primary tabular-nums">
                            {meals} meals
                          </p>
                          <p className="font-mono text-mono-sm text-light-secondary tabular-nums">
                            ₹{(meals * rules.perMealRate).toLocaleString('en-IN')}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>

              <section className="lg:col-span-7 bg-light-surface-container-lowest card-3d border border-light-outline-variant rounded-md p-gutter-lg flex flex-col gap-gutter-sm">
                <h2 className="font-headline text-headline-md text-light-primary">
                  Immutable Audit Logs
                </h2>
                <div className="max-h-72 overflow-y-auto flex flex-col gap-gutter-xs">
                  {auditLogs.map((log) => (
                    <article
                      key={log.id}
                      className="p-gutter-sm rounded border border-light-outline-variant bg-light-surface-container-low flex flex-col gap-0.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-mono-sm text-light-primary">{log.action}</span>
                        <span className="font-label text-label-sm text-light-on-surface-variant">
                          {log.actorName} ({log.actorRole})
                        </span>
                      </div>
                      <p className="font-body text-body-sm text-light-on-surface-variant">
                        {log.details}
                      </p>
                    </article>
                  ))}
                </div>
              </section>
            </div>
          </div>
        )}
      </main>

      {/* Bottom Navigation Bar */}
      <nav
        aria-label="Secretary Navigation"
        className="fixed bottom-0 left-0 right-0 z-20 bg-light-surface-container-lowest border-t border-light-outline-variant px-gutter-md py-gutter-sm"
      >
        <div className="max-w-5xl mx-auto grid grid-cols-4 gap-gutter-xs">
          {(
            [
              { id: 'approvals', icon: 'fact_check', label: 'Approvals' },
              { id: 'rotation', icon: 'autorenew', label: 'Rotation' },
              { id: 'notices', icon: 'campaign', label: 'Notices' },
              { id: 'rules', icon: 'tune', label: 'Rules' },
            ] as const
          ).map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`min-h-[44px] flex flex-col items-center justify-center gap-gutter-xs transition-colors ${
                  active ? 'text-light-primary' : 'text-light-on-surface-variant hover:text-light-primary'
                }`}
              >
                <span
                  className={`material-symbols-outlined text-title-md ${
                    active ? 'material-symbols-filled' : ''
                  }`}
                  aria-hidden="true"
                >
                  {tab.icon}
                </span>
                <span className="font-label text-label-sm">{tab.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      <NotificationsModal
        open={notifOpen}
        notifications={notifications}
        onClose={() => setNotifOpen(false)}
        onMarkRead={onMarkNotificationRead}
        onMarkAllRead={onMarkAllNotificationsRead}
      />
    </div>
  );
}
