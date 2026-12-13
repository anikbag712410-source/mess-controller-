import { useMemo, useState } from 'react';
import type {
  Announcement,
  DailyMenu,
  FinePayment,
  IstClockStatus,
  ManagerRotationSlot,
  MessRulesConfig,
} from '../../shared/types.ts';
import { addDaysIst, formatCountdown, formatDisplayDate } from '../lib/istClock.ts';
import type {
  FirestoreFineRecord,
  FirestoreMealRecord,
  FirestoreUserProfile,
  NotificationItem,
} from '../services/messFirestore.ts';
import { NotificationsModal } from './NotificationsModal.tsx';

type StudentTab = 'meals' | 'history' | 'fines' | 'notices';

interface StudentDashboardProps {
  profile: FirestoreUserProfile;
  ist: IstClockStatus;
  rules: MessRulesConfig;
  mealRecords: FirestoreMealRecord[];
  fines: FirestoreFineRecord[];
  finePayments: FinePayment[];
  announcements: Announcement[];
  rotations: ManagerRotationSlot[];
  menus: DailyMenu[];
  notifications: NotificationItem[];
  onToggleMeal: (dateStr: string, mealType: 'lunch' | 'dinner', nextValue: boolean) => Promise<void>;
  onRecordPayment: (params: {
    fine: FirestoreFineRecord;
    amount: number;
    paymentRef: string;
    method: FinePayment['method'];
  }) => Promise<void>;
  onMarkNotificationRead: (id: string) => Promise<void>;
  onMarkAllNotificationsRead: () => Promise<void>;
  onSignOut: () => Promise<void>;
}

export function StudentDashboard({
  profile,
  ist,
  rules,
  mealRecords,
  fines,
  finePayments,
  announcements,
  rotations,
  menus,
  notifications,
  onToggleMeal,
  onRecordPayment,
  onMarkNotificationRead,
  onMarkAllNotificationsRead,
  onSignOut,
}: StudentDashboardProps) {
  const [activeTab, setActiveTab] = useState<StudentTab>('meals');
  const [notifOpen, setNotifOpen] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [payingFineId, setPayingFineId] = useState<string | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState<FinePayment['method']>('UPI');
  const [upiRef, setUpiRef] = useState('');
  const [historyFilter, setHistoryFilter] = useState<'all' | 'on' | 'off'>('all');

  const unreadCount = notifications.filter((n) => !n.read).length;

  const toggleByDate = useMemo(() => {
    const map = new Map<string, FirestoreMealRecord>();
    for (const item of mealRecords) {
      map.set(item.date, item);
    }
    return map;
  }, [mealRecords]);

  const lunchRecord = toggleByDate.get(ist.lunchCardDateStr);
  const dinnerRecord = toggleByDate.get(ist.dinnerCardDateStr);

  const lunchOn = lunchRecord ? lunchRecord.lunch : true;
  const dinnerOn = dinnerRecord ? dinnerRecord.dinner : true;

  const lunchMenuObj = menus.find((m) => m.date === ist.lunchCardDateStr);
  const dinnerMenuObj = menus.find((m) => m.date === ist.dinnerCardDateStr);

  const lunchMenuText = lunchMenuObj?.lunchMenu || 'Rice, Dal, Aloo Posto, Egg Curry';
  const dinnerMenuText = dinnerMenuObj?.dinnerMenu || 'Roti, Tadka Dal, Mixed Veg, Sweet';

  const monthPrefix = ist.istDateStr.slice(0, 7);
  const monthStats = useMemo(() => {
    const rows = mealRecords.filter((m) => m.date.startsWith(monthPrefix) && m.date <= ist.istDateStr);
    const lunchCount = rows.reduce((acc, r) => acc + (r.lunch ? 1 : 0), 0);
    const dinnerCount = rows.reduce((acc, r) => acc + (r.dinner ? 1 : 0), 0);
    return {
      total: lunchCount + dinnerCount,
      lunchCount,
      dinnerCount,
    };
  }, [mealRecords, monthPrefix, ist.istDateStr]);

  const approvedUnpaidFines = fines.filter(
    (f) => f.approvalStatus === 'approved' && f.paymentStatus !== 'Paid' && f.paymentStatus !== 'Waived',
  );
  const pendingFineTotal = approvedUnpaidFines.reduce(
    (sum, f) => sum + Math.max(0, f.amount - f.paidAmount),
    0,
  );
  const latestApprovedFine = approvedUnpaidFines[0] || fines.find((f) => f.approvalStatus === 'approved') || fines[0];

  const activeRotations = useMemo(() => rotations.filter((r) => r.active), [rotations]);

  const upcomingDates = useMemo(
    () => [addDaysIst(ist.tomorrowDateStr, 1), addDaysIst(ist.tomorrowDateStr, 2)],
    [ist.tomorrowDateStr],
  );

  const filteredHistory = useMemo(() => {
    return mealRecords.filter((row) => {
      if (historyFilter === 'on') return row.lunch && row.dinner;
      if (historyFilter === 'off') return !row.lunch || !row.dinner;
      return true;
    });
  }, [mealRecords, historyFilter]);

  const handleToggle = async (dateStr: string, mealType: 'lunch' | 'dinner', nextValue: boolean) => {
    const key = `${dateStr}_${mealType}`;
    setBusyKey(key);
    try {
      await onToggleMeal(dateStr, mealType, nextValue);
    } finally {
      setBusyKey(null);
    }
  };

  const handleConfirmPayment = async (fine: FirestoreFineRecord) => {
    setBusyKey(fine.id);
    try {
      const remaining = Math.max(1, fine.amount - fine.paidAmount);
      const amt = Math.min(remaining, Math.max(1, Number(payAmount) || remaining));
      await onRecordPayment({
        fine,
        amount: amt,
        paymentRef: upiRef || `UPI-BCKV-${Date.now().toString().slice(-6)}`,
        method: payMethod,
      });
      setPayingFineId(null);
      setPayAmount('');
      setUpiRef('');
    } finally {
      setBusyKey(null);
    }
  };

  const exportHistoryCsv = () => {
    const header = 'Date,Student ID,Student Name,Lunch,Dinner,Secretary Override\n';
    const body = mealRecords
      .map(
        (m) =>
          `${m.date},${profile.portalId},"${profile.name}",${m.lunch ? 'ON' : 'OFF'},${m.dinner ? 'ON' : 'OFF'},${m.secretaryOverride ? 'YES' : 'NO'}`,
      )
      .join('\n');
    const blob = new Blob([header + body], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${profile.portalId}_meal_history.csv`;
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
                restaurant
              </span>
            </div>
            <div className="min-w-0">
              <h1 className="font-title text-title-md text-light-on-primary leading-tight truncate">
                {profile.name}
              </h1>
              <p className="font-mono text-mono-sm text-light-on-primary-container tabular-nums truncate">
                {profile.portalId} • {profile.hostel}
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
                <span
                  role="status"
                  aria-label={`${unreadCount} unread notifications`}
                  className="absolute top-2 right-2 w-2 h-2 rounded-full bg-light-secondary-container"
                />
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

      {/* Main Dashboard Content */}
      <main className="flex-1 w-full max-w-5xl mx-auto px-gutter-lg py-gutter-md flex flex-col gap-gutter-md">
        {/* Urgent IST Cutoff Banner */}
        <section
          aria-label="IST Meal Deadline Countdown"
          className="bg-gradient-to-r from-light-primary-container via-light-primary to-light-secondary card-3d text-light-on-primary rounded-md p-gutter-md flex items-center justify-between gap-gutter-sm"
        >
          <div className="flex items-center gap-gutter-sm">
            <span
              className="material-symbols-outlined text-light-secondary-container text-headline-lg-mobile"
              aria-hidden="true"
            >
              timer
            </span>
            <div>
              <p className="font-label text-label-sm text-light-on-primary-container">
                {ist.nextCutoffTitle}
              </p>
              <p className="font-body text-body-sm text-light-on-primary">{ist.nextCutoffSubtitle}</p>
            </div>
          </div>
          <div className="text-right shrink-0">
            <span className="font-mono text-mono-md text-light-secondary-container tabular-nums">
              {formatCountdown(ist.countdownSeconds)}
            </span>
            <p className="font-label text-label-sm text-light-on-primary-container">REMAINING</p>
          </div>
        </section>

        {/* TAB 1: MEALS */}
        {activeTab === 'meals' && (
          <>
            <section aria-label="Daily Meal Controls" className="flex flex-col gap-gutter-sm">
              <div className="flex items-center justify-between">
                <h2 className="font-headline text-headline-md text-light-primary">
                  Meal Controls (IST)
                </h2>
                <span className="font-mono text-mono-sm text-light-on-surface-variant tabular-nums">
                  {ist.formattedTimeShort}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-gutter-md items-stretch">
                {/* Lunch Card */}
                <article
                  className={`h-full bg-gradient-to-b ${
                    ist.lunchLocked
                      ? 'from-light-surface-container-low to-light-surface-container'
                      : 'from-light-surface-container-lowest to-light-surface-container-low'
                  } card-3d border border-light-outline-variant rounded-md p-gutter-md flex flex-col justify-between gap-gutter-md`}
                >
                  <header className="flex flex-col gap-gutter-xs">
                    <div className="flex items-center justify-between gap-gutter-xs">
                      <span className="font-label text-label-sm text-light-on-surface-variant">
                        {ist.lunchCardDateBadge}
                      </span>
                      <span
                        role="status"
                        className={`inline-flex items-center px-gutter-sm py-gutter-xs rounded-full font-label text-label-sm ${
                          ist.lunchLocked
                            ? 'bg-light-error-container text-light-on-error-container'
                            : lunchOn
                              ? 'bg-light-secondary-container text-light-on-secondary-container'
                              : 'bg-light-surface-container-high text-light-on-surface-variant'
                        }`}
                      >
                        {ist.lunchLocked ? 'LOCKED' : lunchOn ? 'ON' : 'OFF'}
                      </span>
                    </div>
                    <h3 className="font-title text-title-md text-light-primary">Lunch</h3>
                    <p className="font-body text-body-sm text-light-on-surface-variant">
                      {ist.lunchCutoffLabel}
                    </p>
                  </header>

                  <p className="font-body text-body-sm text-light-on-surface text-balance">
                    {lunchMenuText}
                  </p>

                  <footer>
                    {ist.lunchLocked ? (
                      <button
                        type="button"
                        disabled
                        className="w-full min-h-[44px] py-gutter-sm px-gutter-sm rounded bg-light-surface-container-high text-light-on-surface-variant font-label text-label-lg opacity-80 cursor-not-allowed flex items-center justify-center gap-gutter-xs"
                      >
                        <span className="material-symbols-outlined text-body-md" aria-hidden="true">
                          lock
                        </span>
                        <span>{lunchOn ? 'Meal ON' : 'Meal OFF'}</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={busyKey === `${ist.lunchCardDateStr}_lunch`}
                        onClick={() => void handleToggle(ist.lunchCardDateStr, 'lunch', !lunchOn)}
                        className={`w-full min-h-[44px] py-gutter-sm px-gutter-sm rounded font-label text-label-lg transition-transform duration-150 ${
                          lunchOn
                            ? 'bg-gradient-to-b from-light-secondary to-light-on-secondary-container btn-3d-green text-light-on-secondary'
                            : 'border border-light-outline-variant bg-gradient-to-b from-light-surface-container-lowest to-light-surface-container-low btn-3d-white text-light-primary'
                        }`}
                      >
                        {busyKey === `${ist.lunchCardDateStr}_lunch`
                          ? 'Saving...'
                          : lunchOn
                            ? 'Turn OFF'
                            : 'Turn ON'}
                      </button>
                    )}
                  </footer>
                </article>

                {/* Dinner Card */}
                <article
                  className={`h-full bg-gradient-to-b ${
                    ist.dinnerLocked
                      ? 'from-light-surface-container-low to-light-surface-container'
                      : 'from-light-surface-container-lowest to-light-surface-container-low'
                  } card-3d border border-light-outline-variant rounded-md p-gutter-md flex flex-col justify-between gap-gutter-md`}
                >
                  <header className="flex flex-col gap-gutter-xs">
                    <div className="flex items-center justify-between gap-gutter-xs">
                      <span className="font-label text-label-sm text-light-on-surface-variant">
                        {ist.dinnerCardDateBadge}
                      </span>
                      <span
                        role="status"
                        className={`inline-flex items-center gap-gutter-xs px-gutter-sm py-gutter-xs rounded-full font-label text-label-sm ${
                          ist.dinnerLocked
                            ? 'bg-light-error-container text-light-on-error-container'
                            : dinnerOn
                              ? 'bg-light-secondary-container text-light-on-secondary-container'
                              : 'bg-light-surface-container-high text-light-on-surface-variant'
                        }`}
                      >
                        {ist.dinnerLocked ? 'LOCKED' : dinnerOn ? 'ON' : 'OFF'}
                      </span>
                    </div>
                    <h3 className="font-title text-title-md text-light-primary">Dinner</h3>
                    <p className="font-body text-body-sm text-light-on-surface-variant">
                      {ist.dinnerCutoffLabel}
                    </p>
                  </header>

                  <p className="font-body text-body-sm text-light-on-surface">{dinnerMenuText}</p>

                  <footer>
                    {ist.dinnerLocked ? (
                      <button
                        type="button"
                        disabled
                        className="w-full min-h-[44px] py-gutter-sm px-gutter-sm rounded bg-light-surface-container-high text-light-on-surface-variant font-label text-label-lg opacity-80 cursor-not-allowed flex items-center justify-center gap-gutter-xs"
                      >
                        <span className="material-symbols-outlined text-body-md" aria-hidden="true">
                          lock
                        </span>
                        <span>{dinnerOn ? 'Meal ON' : 'Meal OFF'}</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={busyKey === `${ist.dinnerCardDateStr}_dinner`}
                        onClick={() => void handleToggle(ist.dinnerCardDateStr, 'dinner', !dinnerOn)}
                        className={`w-full min-h-[44px] py-gutter-sm px-gutter-sm rounded font-label text-label-lg transition-transform duration-150 ${
                          dinnerOn
                            ? 'bg-gradient-to-b from-light-secondary to-light-on-secondary-container btn-3d-green text-light-on-secondary'
                            : 'border border-light-outline-variant bg-gradient-to-b from-light-surface-container-lowest to-light-surface-container-low btn-3d-white text-light-primary'
                        }`}
                      >
                        {busyKey === `${ist.dinnerCardDateStr}_dinner`
                          ? 'Saving...'
                          : dinnerOn
                            ? 'Turn OFF'
                            : 'Turn ON'}
                      </button>
                    )}
                  </footer>
                </article>
              </div>
            </section>

            {/* Monthly Statistics & Fine Summary */}
            <section
              aria-label="Monthly Meal and Fine Summary"
              className="grid grid-cols-3 gap-gutter-sm items-stretch"
            >
              <article className="h-full bg-gradient-to-b from-light-surface-container-lowest to-light-surface-container-low card-3d border border-light-outline-variant rounded-md p-gutter-md flex flex-col justify-between gap-gutter-xs">
                <span className="font-label text-label-sm text-light-on-surface-variant">
                  DEC MEALS
                </span>
                <span className="font-headline text-headline-lg-mobile text-light-primary tabular-nums">
                  {monthStats.total}
                </span>
                <span className="font-body text-body-sm text-light-secondary tabular-nums">
                  {monthStats.lunchCount}L • {monthStats.dinnerCount}D
                </span>
              </article>

              <article className="h-full bg-gradient-to-b from-light-surface-container-lowest to-light-surface-container-low card-3d border border-light-outline-variant rounded-md p-gutter-md flex flex-col justify-between gap-gutter-xs">
                <span className="font-label text-label-sm text-light-on-surface-variant">
                  PENDING FINE
                </span>
                <span className="font-headline text-headline-lg-mobile text-warning tabular-nums">
                  ₹{pendingFineTotal}
                </span>
                <span className="font-body text-body-sm text-light-on-surface-variant">
                  {approvedUnpaidFines.length}{' '}
                  {approvedUnpaidFines.length === 1 ? 'record' : 'records'}
                </span>
              </article>

              <article className="h-full bg-gradient-to-b from-light-surface-container-lowest to-light-surface-container-low card-3d border border-light-outline-variant rounded-md p-gutter-md flex flex-col justify-between gap-gutter-xs">
                <span className="font-label text-label-sm text-light-on-surface-variant">
                  PAID DUES
                </span>
                <span className="font-headline text-headline-lg-mobile text-light-secondary tabular-nums">
                  ₹{rules.monthlyMessBaseFee.toLocaleString('en-IN')}
                </span>
                <span className="font-body text-body-sm text-light-on-surface-variant">
                  Up to Nov
                </span>
              </article>
            </section>

            {/* Recent Fine Record */}
            {latestApprovedFine && (
              <button
                type="button"
                onClick={() => setActiveTab('fines')}
                className="w-full text-left bg-gradient-to-b from-light-surface-container-lowest to-light-surface-container-low card-3d border border-light-outline-variant rounded-md p-gutter-md flex items-center justify-between gap-gutter-sm hover:border-light-primary transition-colors"
              >
                <div className="flex items-center gap-gutter-md min-w-0">
                  <div className="w-9 h-9 rounded bg-warning-container text-on-warning-container flex items-center justify-center shrink-0">
                    <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                      receipt_long
                    </span>
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-gutter-sm flex-wrap">
                      <h3 className="font-label text-label-lg text-light-on-surface">
                        {latestApprovedFine.category}
                      </h3>
                      <span
                        role="status"
                        className={`px-gutter-sm py-gutter-xs rounded-full font-label text-label-sm ${
                          latestApprovedFine.paymentStatus === 'Paid'
                            ? 'bg-light-secondary-container text-light-on-secondary-container'
                            : latestApprovedFine.paymentStatus === 'Waived'
                              ? 'bg-light-surface-container-high text-light-on-surface-variant'
                              : 'bg-warning-container text-on-warning-container'
                        }`}
                      >
                        {latestApprovedFine.paymentStatus.toUpperCase()}
                      </span>
                    </div>
                    <p className="font-body text-body-sm text-light-on-surface-variant truncate">
                      {latestApprovedFine.dateLabel} •{' '}
                      {latestApprovedFine.reviewedBy || 'Awaiting Secretary'}
                    </p>
                  </div>
                </div>
                <span className="font-mono text-mono-md text-light-primary tabular-nums shrink-0">
                  ₹{latestApprovedFine.amount}
                </span>
              </button>
            )}

            {/* Advance Meal Schedule */}
            <section className="flex flex-col gap-gutter-sm">
              <h2 className="font-headline text-headline-md text-light-primary">
                Advance Meal Schedule
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-sm">
                {upcomingDates.map((d) => {
                  const rec = toggleByDate.get(d);
                  const lOn = rec ? rec.lunch : true;
                  const dOn = rec ? rec.dinner : true;
                  const menu = menus.find((m) => m.date === d);
                  return (
                    <article
                      key={d}
                      className="bg-light-surface-container-lowest card-3d border border-light-outline-variant rounded-md p-gutter-md flex flex-col gap-gutter-sm"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-label text-label-lg text-light-primary">
                          {formatDisplayDate(d)}
                        </span>
                        <span className="font-label text-label-sm text-light-secondary">
                          ADVANCE OPEN
                        </span>
                      </div>
                      <p className="font-body text-body-sm text-light-on-surface-variant">
                        Lunch: {menu?.lunchMenu || 'Chef Special'} • Dinner:{' '}
                        {menu?.dinnerMenu || 'Roti & Curry'}
                      </p>
                      <div className="grid grid-cols-2 gap-gutter-sm">
                        <button
                          type="button"
                          disabled={busyKey === `${d}_lunch`}
                          onClick={() => void handleToggle(d, 'lunch', !lOn)}
                          className={`min-h-[40px] px-3 py-1.5 rounded font-label text-label-sm transition-colors ${
                            lOn
                              ? 'bg-light-secondary-container text-light-on-secondary-container'
                              : 'bg-light-surface-container-high text-light-on-surface-variant'
                          }`}
                        >
                          Lunch: {lOn ? 'ON' : 'OFF'}
                        </button>
                        <button
                          type="button"
                          disabled={busyKey === `${d}_dinner`}
                          onClick={() => void handleToggle(d, 'dinner', !dOn)}
                          className={`min-h-[40px] px-3 py-1.5 rounded font-label text-label-sm transition-colors ${
                            dOn
                              ? 'bg-light-secondary-container text-light-on-secondary-container'
                              : 'bg-light-surface-container-high text-light-on-surface-variant'
                          }`}
                        >
                          Dinner: {dOn ? 'ON' : 'OFF'}
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>

            {/* Announcements Feed */}
            <section aria-label="Mess Announcements" className="flex flex-col gap-gutter-sm">
              <div className="flex items-center justify-between">
                <h2 className="font-headline text-headline-md text-light-primary">
                  Mess Announcements
                </h2>
                <button
                  type="button"
                  onClick={() => setActiveTab('notices')}
                  className="font-label text-label-sm text-light-primary hover:underline"
                >
                  View all
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-gutter-sm">
                {announcements.slice(0, 2).map((ann) => (
                  <article
                    key={ann.id}
                    className="bg-gradient-to-b from-light-surface-container-lowest to-light-surface-container-low card-3d border border-light-outline-variant rounded-md p-gutter-md flex flex-col gap-gutter-xs"
                  >
                    <div className="flex items-center justify-between gap-gutter-sm">
                      <span className="font-label text-label-lg text-light-primary">{ann.title}</span>
                      <span className="font-body text-body-sm text-light-on-surface-variant shrink-0">
                        {ann.dateLabel}
                      </span>
                    </div>
                    <p className="font-body text-body-sm text-light-on-surface-variant text-pretty">
                      {ann.body}
                    </p>
                  </article>
                ))}
              </div>
            </section>
          </>
        )}

        {/* TAB 2: HISTORY */}
        {activeTab === 'history' && (
          <section className="flex flex-col gap-gutter-md">
            <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
              <div>
                <h2 className="font-headline text-headline-md text-light-primary">
                  Meal History Ledger
                </h2>
                <p className="font-body text-body-sm text-light-on-surface-variant">
                  Estimated Dec Bill: ₹
                  {(monthStats.total * rules.perMealRate).toLocaleString('en-IN')} ({monthStats.total}{' '}
                  meals × ₹{rules.perMealRate})
                </p>
              </div>
              <button
                type="button"
                onClick={exportHistoryCsv}
                className="min-h-[40px] px-4 py-2 rounded bg-light-primary text-light-on-primary font-label text-label-sm btn-3d-navy inline-flex items-center gap-1.5"
              >
                <span className="material-symbols-outlined text-body-md" aria-hidden="true">
                  download
                </span>
                <span>Export CSV</span>
              </button>
            </div>

            <div className="flex items-center gap-1 p-1 bg-light-surface-container rounded-md border border-light-outline-variant self-start">
              {(
                [
                  { id: 'all', label: 'All Days' },
                  { id: 'on', label: 'Both Meals ON' },
                  { id: 'off', label: 'Skipped / OFF' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setHistoryFilter(f.id)}
                  className={`min-h-[36px] px-3 py-1.5 rounded font-label text-label-sm transition-colors ${
                    historyFilter === f.id
                      ? 'bg-light-primary text-light-on-primary'
                      : 'text-light-on-surface-variant hover:text-light-primary'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            <div className="bg-light-surface-container-lowest card-3d border border-light-outline-variant rounded-md overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-light-surface-container-low border-b border-light-outline-variant">
                      <th className="px-gutter-md py-gutter-sm font-label text-label-sm text-light-on-surface-variant">
                        Date (IST)
                      </th>
                      <th className="px-gutter-md py-gutter-sm font-label text-label-sm text-light-on-surface-variant">
                        Lunch
                      </th>
                      <th className="px-gutter-md py-gutter-sm font-label text-label-sm text-light-on-surface-variant">
                        Dinner
                      </th>
                      <th className="px-gutter-md py-gutter-sm font-label text-label-sm text-light-on-surface-variant text-right">
                        Day Count
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredHistory.map((row) => (
                      <tr
                        key={row.id}
                        className="border-b border-light-outline-variant last:border-b-0 hover:bg-light-surface-container-low"
                      >
                        <td className="px-gutter-md py-gutter-sm font-mono text-mono-sm text-light-primary tabular-nums">
                          {formatDisplayDate(row.date)}
                          {row.secretaryOverride && (
                            <span className="ml-2 font-label text-label-sm text-warning">
                              (Secretary Override)
                            </span>
                          )}
                        </td>
                        <td className="px-gutter-md py-gutter-sm">
                          <span
                            className={`px-2 py-0.5 rounded-full font-label text-label-sm ${
                              row.lunch
                                ? 'bg-light-secondary-container text-light-on-secondary-container'
                                : 'bg-light-surface-container-high text-light-on-surface-variant'
                            }`}
                          >
                            {row.lunch ? 'ON' : 'OFF'}
                          </span>
                        </td>
                        <td className="px-gutter-md py-gutter-sm">
                          <span
                            className={`px-2 py-0.5 rounded-full font-label text-label-sm ${
                              row.dinner
                                ? 'bg-light-secondary-container text-light-on-secondary-container'
                                : 'bg-light-surface-container-high text-light-on-surface-variant'
                            }`}
                          >
                            {row.dinner ? 'ON' : 'OFF'}
                          </span>
                        </td>
                        <td className="px-gutter-md py-gutter-sm font-mono text-mono-sm text-right tabular-nums">
                          {(row.lunch ? 1 : 0) + (row.dinner ? 1 : 0)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </section>
        )}

        {/* TAB 3: FINES & PAYMENT HISTORY */}
        {activeTab === 'fines' && (
          <section className="flex flex-col gap-gutter-lg">
            <div className="flex flex-col gap-gutter-sm">
              <div>
                <h2 className="font-headline text-headline-md text-light-primary">
                  Fines &amp; Mess Dues
                </h2>
                <p className="font-body text-body-sm text-light-on-surface-variant">
                  Only Secretary-approved fines appear as payable dues. Partial and full payments are
                  permanently logged.
                </p>
              </div>

              {fines.filter((f) => f.approvalStatus !== 'pending_approval').length === 0 ? (
                <div className="bg-light-surface-container-lowest card-3d border border-light-outline-variant rounded-md p-8 text-center">
                  <p className="font-body text-body-md text-light-on-surface-variant">
                    Zero approved fines on record for {profile.portalId}.
                  </p>
                </div>
              ) : (
                <div className="flex flex-col gap-gutter-sm">
                  {fines
                    .filter((f) => f.approvalStatus !== 'pending_approval')
                    .map((fine) => {
                      const remaining = Math.max(0, fine.amount - fine.paidAmount);
                      return (
                        <article
                          key={fine.id}
                          className="bg-gradient-to-b from-light-surface-container-lowest to-light-surface-container-low card-3d border border-light-outline-variant rounded-md p-gutter-md flex flex-col gap-gutter-sm"
                        >
                          <div className="flex items-start justify-between gap-gutter-sm">
                            <div>
                              <div className="flex items-center gap-gutter-sm flex-wrap">
                                <h3 className="font-label text-label-lg text-light-primary">
                                  {fine.category}
                                </h3>
                                <span
                                  className={`px-2 py-0.5 rounded-full font-label text-label-sm ${
                                    fine.paymentStatus === 'Paid'
                                      ? 'bg-light-secondary-container text-light-on-secondary-container'
                                      : fine.paymentStatus === 'Waived'
                                        ? 'bg-light-surface-container-high text-light-on-surface-variant'
                                        : 'bg-warning-container text-on-warning-container'
                                  }`}
                                >
                                  {fine.paymentStatus.toUpperCase()}
                                </span>
                              </div>
                              <p className="font-body text-body-sm text-light-on-surface-variant mt-1">
                                {fine.reason}
                              </p>
                              <p className="font-body text-body-sm text-light-on-surface-variant mt-1">
                                {fine.dateLabel} • Reported by {fine.reportedByName} •{' '}
                                {fine.reviewedBy || 'Approved by Secretary'}
                              </p>
                            </div>
                            <div className="text-right shrink-0">
                              <span className="font-mono text-headline-md text-light-primary tabular-nums block">
                                ₹{fine.amount}
                              </span>
                              {fine.paidAmount > 0 && remaining > 0 && (
                                <span className="font-mono text-mono-sm text-light-secondary tabular-nums">
                                  Paid ₹{fine.paidAmount} • Due ₹{remaining}
                                </span>
                              )}
                            </div>
                          </div>

                          {fine.approvalStatus === 'approved' && remaining > 0 && (
                            <div className="pt-gutter-sm border-t border-light-outline-variant flex flex-col gap-gutter-sm">
                              {payingFineId === fine.id ? (
                                <div className="grid grid-cols-1 sm:grid-cols-4 gap-gutter-sm">
                                  <input
                                    type="number"
                                    min={1}
                                    max={remaining}
                                    value={payAmount || String(remaining)}
                                    onChange={(e) => setPayAmount(e.target.value)}
                                    placeholder={`Amount (max ₹${remaining})`}
                                    className="px-3 py-2 rounded border border-light-outline-variant bg-light-surface-container-lowest font-mono text-mono-sm"
                                  />
                                  <select
                                    value={payMethod}
                                    onChange={(e) =>
                                      setPayMethod(e.target.value as FinePayment['method'])
                                    }
                                    className="px-3 py-2 rounded border border-light-outline-variant bg-light-surface-container-lowest font-body text-body-sm"
                                  >
                                    <option value="UPI">UPI</option>
                                    <option value="Hostel Challan">Hostel Challan</option>
                                    <option value="Cash">Cash</option>
                                  </select>
                                  <input
                                    type="text"
                                    value={upiRef}
                                    onChange={(e) => setUpiRef(e.target.value)}
                                    placeholder="Transaction / Challan Ref"
                                    className="px-3 py-2 rounded border border-light-outline-variant bg-light-surface-container-lowest font-mono text-mono-sm"
                                  />
                                  <div className="flex gap-gutter-xs">
                                    <button
                                      type="button"
                                      disabled={busyKey === fine.id}
                                      onClick={() => void handleConfirmPayment(fine)}
                                      className="flex-1 min-h-[40px] px-3 py-2 rounded bg-gradient-to-b from-light-secondary to-light-on-secondary-container btn-3d-green text-light-on-secondary font-label text-label-sm"
                                    >
                                      {busyKey === fine.id ? 'Saving...' : 'Pay'}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setPayingFineId(null)}
                                      className="min-h-[40px] px-3 py-2 rounded border border-light-outline-variant bg-light-surface-container-lowest font-label text-label-sm"
                                    >
                                      Cancel
                                    </button>
                                  </div>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setPayingFineId(fine.id);
                                    setPayAmount(String(remaining));
                                  }}
                                  className="self-start min-h-[40px] px-4 py-2 rounded bg-gradient-to-b from-light-primary-container to-light-primary btn-3d-navy text-light-on-primary font-label text-label-sm"
                                >
                                  Record Payment (Full or Partial)
                                </button>
                              )}
                            </div>
                          )}
                        </article>
                      );
                    })}
                </div>
              )}
            </div>

            {/* Permanent Payment Transactions */}
            <div className="flex flex-col gap-gutter-sm">
              <h2 className="font-headline text-headline-md text-light-primary">
                Permanent Payment History
              </h2>
              {finePayments.length === 0 ? (
                <p className="font-body text-body-sm text-light-on-surface-variant">
                  No fine payment transactions recorded yet.
                </p>
              ) : (
                <div className="bg-light-surface-container-lowest card-3d border border-light-outline-variant rounded-md overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="bg-light-surface-container-low border-b border-light-outline-variant">
                          <th className="px-gutter-md py-gutter-sm font-label text-label-sm text-light-on-surface-variant">
                            Reference
                          </th>
                          <th className="px-gutter-md py-gutter-sm font-label text-label-sm text-light-on-surface-variant">
                            Fine ID
                          </th>
                          <th className="px-gutter-md py-gutter-sm font-label text-label-sm text-light-on-surface-variant">
                            Method
                          </th>
                          <th className="px-gutter-md py-gutter-sm font-label text-label-sm text-light-on-surface-variant text-right">
                            Amount
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {finePayments.map((p) => (
                          <tr
                            key={p.id}
                            className="border-b border-light-outline-variant last:border-b-0"
                          >
                            <td className="px-gutter-md py-gutter-sm font-mono text-mono-sm text-light-primary">
                              {p.paymentRef}
                            </td>
                            <td className="px-gutter-md py-gutter-sm font-mono text-mono-sm text-light-on-surface-variant">
                              {p.fineId}
                            </td>
                            <td className="px-gutter-md py-gutter-sm font-body text-body-sm">
                              {p.method}
                            </td>
                            <td className="px-gutter-md py-gutter-sm font-mono text-mono-sm text-right text-light-secondary tabular-nums">
                              ₹{p.amount}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          </section>
        )}

        {/* TAB 4: NOTICES & ROTATION */}
        {activeTab === 'notices' && (
          <section className="flex flex-col gap-gutter-lg">
            <div className="flex flex-col gap-gutter-sm">
              <h2 className="font-headline text-headline-md text-light-primary">
                All Mess Announcements
              </h2>
              {announcements.map((ann) => (
                <article
                  key={ann.id}
                  className="bg-gradient-to-b from-light-surface-container-lowest to-light-surface-container-low card-3d border border-light-outline-variant rounded-md p-gutter-md flex flex-col gap-gutter-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-label text-label-lg text-light-primary">{ann.title}</span>
                    <span className="font-body text-body-sm text-light-on-surface-variant">
                      {ann.dateLabel}
                    </span>
                  </div>
                  <p className="font-body text-body-sm text-light-on-surface-variant">{ann.body}</p>
                  <p className="font-body text-body-sm text-light-on-surface-variant">
                    Issued by {ann.author}
                  </p>
                </article>
              ))}
            </div>

            <div className="flex flex-col gap-gutter-sm">
              <h2 className="font-headline text-headline-md text-light-primary">
                Active Monthly Mess Managers (2 Male &amp; 2 Female)
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-sm">
                {activeRotations.map((slot) => (
                  <article
                    key={slot.rotationId}
                    className="bg-light-surface-container-lowest card-3d border border-light-outline-variant rounded-md p-gutter-md flex items-center justify-between gap-2"
                  >
                    <div>
                      <p className="font-label text-label-sm text-light-secondary">
                        {slot.wing.toUpperCase()} WING • {slot.hostel}
                      </p>
                      <p className="font-title text-title-md text-light-primary">{slot.managerName}</p>
                      <p className="font-mono text-mono-sm text-light-on-surface-variant">
                        {slot.managerId} • Expires {slot.expiresAtLabel}
                      </p>
                    </div>
                    <span className="px-2 py-0.5 rounded-full font-label text-label-sm bg-light-secondary-container text-light-on-secondary-container">
                      ACTIVE
                    </span>
                  </article>
                ))}
              </div>
            </div>
          </section>
        )}
      </main>

      {/* Bottom Navigation Bar */}
      <nav
        aria-label="Student Navigation"
        className="fixed bottom-0 left-0 right-0 z-20 bg-light-surface-container-lowest border-t border-light-outline-variant px-gutter-md py-gutter-sm"
      >
        <div className="max-w-5xl mx-auto grid grid-cols-4 gap-gutter-xs">
          {(
            [
              { id: 'meals', icon: 'restaurant_menu', label: 'Meals' },
              { id: 'history', icon: 'calendar_month', label: 'History' },
              { id: 'fines', icon: 'payments', label: 'Fines' },
              { id: 'notices', icon: 'campaign', label: 'Notices' },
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
