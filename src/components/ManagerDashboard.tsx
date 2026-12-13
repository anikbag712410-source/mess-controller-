import { useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import type {
  Announcement,
  DailyMenu,
  FineCategory,
  HostelName,
  IstClockStatus,
  ManagerRotationSlot,
  MessRulesConfig,
} from '../../shared/types.ts';
import { formatCountdown, formatDisplayDate } from '../lib/istClock.ts';
import type {
  FirestoreFineRecord,
  FirestoreMealRecord,
  FirestoreUserProfile,
  NotificationItem,
  StudentRecordItem,
} from '../services/messFirestore.ts';
import { NotificationsModal } from './NotificationsModal.tsx';

type ManagerTab = 'headcount' | 'fines' | 'menu' | 'notices';

const FINE_CATEGORIES: FineCategory[] = [
  'Food wastage',
  'Late meal cancellation',
  'Mess rule violations',
  'Other violations',
];

interface ManagerDashboardProps {
  profile: FirestoreUserProfile;
  ist: IstClockStatus;
  rules: MessRulesConfig;
  roster: StudentRecordItem[];
  mealRecords: FirestoreMealRecord[];
  fines: FirestoreFineRecord[];
  announcements: Announcement[];
  rotations: ManagerRotationSlot[];
  menus: DailyMenu[];
  notifications: NotificationItem[];
  onSubmitFine: (params: {
    student: StudentRecordItem;
    category: FineCategory;
    reason: string;
    amount: number;
  }) => Promise<void>;
  onUpdateMenu: (date: string, lunchMenu: string, dinnerMenu: string) => Promise<void>;
  onPublishAnnouncement: (title: string, body: string, priority: 'normal' | 'urgent') => Promise<void>;
  onMarkNotificationRead: (id: string) => Promise<void>;
  onMarkAllNotificationsRead: () => Promise<void>;
  onSignOut: () => Promise<void>;
}

export function ManagerDashboard({
  profile,
  ist,
  rules,
  roster,
  mealRecords,
  fines,
  announcements,
  rotations,
  menus,
  notifications,
  onSubmitFine,
  onUpdateMenu,
  onPublishAnnouncement,
  onMarkNotificationRead,
  onMarkAllNotificationsRead,
  onSignOut,
}: ManagerDashboardProps) {
  const [activeTab, setActiveTab] = useState<ManagerTab>('headcount');
  const [notifOpen, setNotifOpen] = useState(false);
  const [hostelFilter, setHostelFilter] = useState<'ALL' | HostelName>('ALL');
  const [searchQuery, setSearchQuery] = useState('');

  // Fine Form state
  const [selectedStudentId, setSelectedStudentId] = useState(roster[0]?.studentId || 'BCKV-AG-23041');
  const [fineCategory, setFineCategory] = useState<FineCategory>('Food wastage');
  const [fineAmount, setFineAmount] = useState(String(rules.wastageFineDefault));
  const [fineReason, setFineReason] = useState('');
  const [submittingFine, setSubmittingFine] = useState(false);

  // Menu Editor state
  const tomorrowMenu = menus.find((m) => m.date === ist.tomorrowDateStr);
  const todayMenu = menus.find((m) => m.date === ist.istDateStr);
  const [editDate, setEditDate] = useState(ist.tomorrowDateStr);
  const [lunchMenuInput, setLunchMenuInput] = useState(
    tomorrowMenu?.lunchMenu || 'Rice, Dal, Aloo Posto, Egg Curry',
  );
  const [dinnerMenuInput, setDinnerMenuInput] = useState(
    tomorrowMenu?.dinnerMenu || 'Roti, Chana Masala, Jeera Rice, Papad',
  );
  const [savingMenu, setSavingMenu] = useState(false);

  // Notice Form state
  const [noticeTitle, setNoticeTitle] = useState('');
  const [noticeBody, setNoticeBody] = useState('');
  const [noticePriority, setNoticePriority] = useState<'normal' | 'urgent'>('normal');
  const [publishingNotice, setPublishingNotice] = useState(false);

  const unreadCount = notifications.filter((n) => !n.read).length;

  const activeRotations = useMemo(() => rotations.filter((r) => r.active), [rotations]);

  // Map meal records by studentId + date
  const recordByStudentDate = useMemo(() => {
    const map = new Map<string, FirestoreMealRecord>();
    for (const r of mealRecords) {
      map.set(`${r.studentId}_${r.date}`, r);
    }
    return map;
  }, [mealRecords]);

  const studentRows = useMemo(() => {
    return roster.map((s) => {
      const lunchRec = recordByStudentDate.get(`${s.studentId}_${ist.lunchCardDateStr}`);
      const dinnerRec = recordByStudentDate.get(`${s.studentId}_${ist.dinnerCardDateStr}`);
      return {
        ...s,
        lunchOn: lunchRec ? lunchRec.lunch : true,
        dinnerOn: dinnerRec ? dinnerRec.dinner : true,
      };
    });
  }, [roster, recordByStudentDate, ist.lunchCardDateStr, ist.dinnerCardDateStr]);

  const countsByHostel = useMemo(() => {
    const summary: Record<HostelName, { total: number; lunchOn: number; dinnerOn: number }> = {
      'Hostel 1': { total: 0, lunchOn: 0, dinnerOn: 0 },
      'Hostel 2': { total: 0, lunchOn: 0, dinnerOn: 0 },
      'Ladies Hostel': { total: 0, lunchOn: 0, dinnerOn: 0 },
    };
    for (const s of studentRows) {
      const bucket = summary[s.hostel];
      if (bucket) {
        bucket.total += 1;
        if (s.lunchOn) bucket.lunchOn += 1;
        if (s.dinnerOn) bucket.dinnerOn += 1;
      }
    }
    return summary;
  }, [studentRows]);

  const totalLunchOn = studentRows.filter((s) => s.lunchOn).length;
  const totalDinnerOn = studentRows.filter((s) => s.dinnerOn).length;

  const filteredStudents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return studentRows.filter((s) => {
      if (hostelFilter !== 'ALL' && s.hostel !== hostelFilter) return false;
      if (!q) return true;
      return (
        s.name.toLowerCase().includes(q) ||
        s.studentId.toLowerCase().includes(q) ||
        s.room.toLowerCase().includes(q)
      );
    });
  }, [studentRows, hostelFilter, searchQuery]);

  const handleEditDateChange = (d: string) => {
    setEditDate(d);
    const existing = menus.find((m) => m.date === d);
    if (existing) {
      setLunchMenuInput(existing.lunchMenu);
      setDinnerMenuInput(existing.dinnerMenu);
    } else if (d === ist.istDateStr && todayMenu) {
      setLunchMenuInput(todayMenu.lunchMenu);
      setDinnerMenuInput(todayMenu.dinnerMenu);
    }
  };

  const handleFineSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const target = roster.find((s) => s.studentId === selectedStudentId) || roster[0];
    if (!target) return;
    setSubmittingFine(true);
    try {
      await onSubmitFine({
        student: target,
        category: fineCategory,
        reason: fineReason || 'Confirmed mess dining hall violation observed.',
        amount: Number(fineAmount) || rules.wastageFineDefault,
      });
      setFineReason('');
    } finally {
      setSubmittingFine(false);
    }
  };

  const handleMenuSave = async (e: FormEvent) => {
    e.preventDefault();
    setSavingMenu(true);
    try {
      await onUpdateMenu(editDate, lunchMenuInput, dinnerMenuInput);
    } finally {
      setSavingMenu(false);
    }
  };

  const handlePublishNotice = async (e: FormEvent) => {
    e.preventDefault();
    if (!noticeTitle.trim() || !noticeBody.trim()) return;
    setPublishingNotice(true);
    try {
      await onPublishAnnouncement(noticeTitle, noticeBody, noticePriority);
      setNoticeTitle('');
      setNoticeBody('');
    } finally {
      setPublishingNotice(false);
    }
  };

  const exportHeadcountCsv = () => {
    const header = `Student ID,Name,Hostel,Room,Lunch (${ist.lunchCardDateBadge}),Dinner (${ist.dinnerCardDateBadge})\n`;
    const rows = filteredStudents
      .map(
        (s) =>
          `${s.studentId},"${s.name}",${s.hostel},${s.room},${s.lunchOn ? 'ON' : 'OFF'},${s.dinnerOn ? 'ON' : 'OFF'}`,
      )
      .join('\n');
    const blob = new Blob([header + rows], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `BCKV_headcount_${ist.istDateStr}.csv`;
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
                supervisor_account
              </span>
            </div>
            <div className="min-w-0">
              <h1 className="font-title text-title-md text-light-on-primary leading-tight truncate">
                {profile.name}
              </h1>
              <p className="font-mono text-mono-sm text-light-on-primary-container tabular-nums truncate">
                {profile.portalId} • {profile.hostel} ({profile.wing || 'Boys'} Wing)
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
        {/* Rotation Expiry & IST Countdown Banner */}
        <section className="bg-gradient-to-r from-light-primary-container via-light-primary to-light-secondary card-3d text-light-on-primary rounded-md p-gutter-md flex items-center justify-between gap-gutter-sm">
          <div className="flex items-center gap-gutter-sm">
            <span
              className="material-symbols-outlined text-light-secondary-container text-headline-lg-mobile"
              aria-hidden="true"
            >
              event_available
            </span>
            <div>
              <p className="font-label text-label-sm text-light-on-primary-container">
                MESS MANAGER ROTATION • {activeRotations[0]?.monthLabel.toUpperCase() || 'ACTIVE COHORT'}
              </p>
              <p className="font-body text-body-sm text-light-on-primary">
                Term expires {activeRotations[0]?.expiresAtLabel || 'month-end'} • {ist.nextCutoffSubtitle}
              </p>
            </div>
          </div>
          <div className="text-right shrink-0">
            <span className="font-mono text-mono-md text-light-secondary-container tabular-nums">
              {formatCountdown(ist.countdownSeconds)}
            </span>
            <p className="font-label text-label-sm text-light-on-primary-container">NEXT LOCK</p>
          </div>
        </section>

        {/* TAB 1: HEADCOUNT */}
        {activeTab === 'headcount' && (
          <>
            <section className="grid grid-cols-2 sm:grid-cols-4 gap-gutter-sm items-stretch">
              <article className="bg-gradient-to-b from-light-surface-container-lowest to-light-surface-container-low card-3d border border-light-outline-variant rounded-md p-gutter-md flex flex-col justify-between gap-1">
                <span className="font-label text-label-sm text-light-on-surface-variant">
                  LUNCH ({ist.lunchCardDateBadge})
                </span>
                <span className="font-headline text-headline-lg-mobile text-light-secondary tabular-nums">
                  {totalLunchOn}/{studentRows.length}
                </span>
                <span className="font-body text-body-sm text-light-on-surface-variant">
                  {ist.lunchLocked ? 'Final Locked' : 'Live Count'}
                </span>
              </article>

              <article className="bg-gradient-to-b from-light-surface-container-lowest to-light-surface-container-low card-3d border border-light-outline-variant rounded-md p-gutter-md flex flex-col justify-between gap-1">
                <span className="font-label text-label-sm text-light-on-surface-variant">
                  DINNER ({ist.dinnerCardDateBadge})
                </span>
                <span className="font-headline text-headline-lg-mobile text-light-primary tabular-nums">
                  {totalDinnerOn}/{studentRows.length}
                </span>
                <span className="font-body text-body-sm text-light-on-surface-variant">
                  {ist.dinnerLocked ? 'Final Locked' : 'Live Count'}
                </span>
              </article>

              {(['Hostel 1', 'Hostel 2'] as HostelName[]).map((h) => (
                <article
                  key={h}
                  className="bg-gradient-to-b from-light-surface-container-lowest to-light-surface-container-low card-3d border border-light-outline-variant rounded-md p-gutter-md flex flex-col justify-between gap-1"
                >
                  <span className="font-label text-label-sm text-light-on-surface-variant">
                    {h.toUpperCase()}
                  </span>
                  <span className="font-headline text-headline-lg-mobile text-light-primary tabular-nums">
                    {countsByHostel[h].lunchOn}L • {countsByHostel[h].dinnerOn}D
                  </span>
                  <span className="font-body text-body-sm text-light-on-surface-variant">
                    {countsByHostel[h].total} boarders
                  </span>
                </article>
              ))}
            </section>

            {/* Filter & Search Bar */}
            <section className="flex flex-col sm:flex-row sm:items-center justify-between gap-gutter-sm">
              <div className="flex flex-wrap items-center gap-1 p-1 bg-light-surface-container rounded-md border border-light-outline-variant">
                {(['ALL', 'Hostel 1', 'Hostel 2', 'Ladies Hostel'] as const).map((h) => (
                  <button
                    key={h}
                    type="button"
                    onClick={() => setHostelFilter(h)}
                    className={`min-h-[36px] px-3 py-1.5 rounded font-label text-label-sm transition-colors whitespace-nowrap ${
                      hostelFilter === h
                        ? 'bg-light-primary text-light-on-primary'
                        : 'text-light-on-surface-variant hover:text-light-primary'
                    }`}
                  >
                    {h === 'ALL' ? 'All Hostels' : h}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-gutter-sm">
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search name or ID..."
                  className="px-3 py-2 rounded border border-light-outline-variant bg-light-surface-container-lowest font-body text-body-sm w-48"
                />
                <button
                  type="button"
                  onClick={exportHeadcountCsv}
                  className="min-h-[40px] px-3 py-2 rounded bg-light-primary text-light-on-primary font-label text-label-sm btn-3d-navy inline-flex items-center gap-1 whitespace-nowrap"
                >
                  <span className="material-symbols-outlined text-body-md" aria-hidden="true">
                    download
                  </span>
                  <span>CSV</span>
                </button>
              </div>
            </section>

            {/* Student Meal Roster Table */}
            <section className="bg-light-surface-container-lowest card-3d border border-light-outline-variant rounded-md overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-light-surface-container-low border-b border-light-outline-variant">
                      <th className="px-gutter-md py-gutter-sm font-label text-label-sm text-light-on-surface-variant">
                        Student
                      </th>
                      <th className="px-gutter-md py-gutter-sm font-label text-label-sm text-light-on-surface-variant">
                        Hostel / Room
                      </th>
                      <th className="px-gutter-md py-gutter-sm font-label text-label-sm text-light-on-surface-variant">
                        Lunch ({ist.lunchCardDateBadge})
                      </th>
                      <th className="px-gutter-md py-gutter-sm font-label text-label-sm text-light-on-surface-variant">
                        Dinner ({ist.dinnerCardDateBadge})
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredStudents.map((s) => (
                      <tr
                        key={s.studentId}
                        className="border-b border-light-outline-variant last:border-b-0 hover:bg-light-surface-container-low"
                      >
                        <td className="px-gutter-md py-gutter-sm">
                          <p className="font-label text-label-lg text-light-primary">{s.name}</p>
                          <p className="font-mono text-mono-sm text-light-on-surface-variant">
                            {s.studentId}
                          </p>
                        </td>
                        <td className="px-gutter-md py-gutter-sm font-body text-body-sm text-light-on-surface">
                          {s.hostel} • {s.room}
                        </td>
                        <td className="px-gutter-md py-gutter-sm">
                          <span
                            className={`px-2 py-0.5 rounded-full font-label text-label-sm ${
                              s.lunchOn
                                ? 'bg-light-secondary-container text-light-on-secondary-container'
                                : 'bg-light-surface-container-high text-light-on-surface-variant'
                            }`}
                          >
                            {s.lunchOn ? 'ON' : 'OFF'}
                          </span>
                        </td>
                        <td className="px-gutter-md py-gutter-sm">
                          <span
                            className={`px-2 py-0.5 rounded-full font-label text-label-sm ${
                              s.dinnerOn
                                ? 'bg-light-secondary-container text-light-on-secondary-container'
                                : 'bg-light-surface-container-high text-light-on-surface-variant'
                            }`}
                          >
                            {s.dinnerOn ? 'ON' : 'OFF'}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </>
        )}

        {/* TAB 2: REPORT FINE */}
        {activeTab === 'fines' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-gutter-lg items-start">
            <form
              onSubmit={handleFineSubmit}
              className="lg:col-span-5 bg-gradient-to-b from-light-surface-container-lowest to-light-surface-container-low card-3d border border-light-outline-variant rounded-md p-gutter-lg flex flex-col gap-gutter-md"
            >
              <div>
                <h2 className="font-headline text-headline-md text-light-primary">
                  Submit Fine Report
                </h2>
                <p className="font-body text-body-sm text-light-on-surface-variant">
                  Managers submit reports only. Only the Mess Secretary can approve, modify, or waive
                  fines.
                </p>
              </div>

              <label className="flex flex-col gap-1">
                <span className="font-label text-label-lg text-light-on-surface">Student</span>
                <select
                  value={selectedStudentId}
                  onChange={(e) => setSelectedStudentId(e.target.value)}
                  className="px-3 py-2.5 rounded border border-light-outline-variant bg-light-surface-container-lowest font-body text-body-md"
                >
                  {roster.map((s) => (
                    <option key={s.studentId} value={s.studentId}>
                      {s.name} ({s.studentId} • {s.hostel})
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex flex-col gap-1">
                <span className="font-label text-label-lg text-light-on-surface">
                  Fine Category
                </span>
                <select
                  value={fineCategory}
                  onChange={(e) => setFineCategory(e.target.value as FineCategory)}
                  className="px-3 py-2.5 rounded border border-light-outline-variant bg-light-surface-container-lowest font-body text-body-md"
                >
                  {FINE_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex flex-col gap-1">
                <span className="font-label text-label-lg text-light-on-surface">
                  Penalty Amount (₹)
                </span>
                <input
                  type="number"
                  min={10}
                  max={5000}
                  required
                  value={fineAmount}
                  onChange={(e) => setFineAmount(e.target.value)}
                  className="px-3 py-2.5 rounded border border-light-outline-variant bg-light-surface-container-lowest font-mono text-mono-md"
                />
              </label>

              <label className="flex flex-col gap-1">
                <span className="font-label text-label-lg text-light-on-surface">
                  Observation Details
                </span>
                <textarea
                  rows={3}
                  required
                  minLength={5}
                  value={fineReason}
                  onChange={(e) => setFineReason(e.target.value)}
                  placeholder="Describe food wastage, late cancellation, or dining rule violation..."
                  className="px-3 py-2 rounded border border-light-outline-variant bg-light-surface-container-lowest font-body text-body-sm"
                />
              </label>

              <button
                type="submit"
                disabled={submittingFine}
                className="w-full min-h-[48px] py-2.5 px-4 rounded bg-gradient-to-b from-light-primary-container to-light-primary btn-3d-navy text-light-on-primary font-label text-label-lg disabled:opacity-60"
              >
                {submittingFine ? 'Submitting Report...' : 'Submit for Secretary Approval'}
              </button>
            </form>

            <section className="lg:col-span-7 flex flex-col gap-gutter-sm">
              <h2 className="font-headline text-headline-md text-light-primary">
                Submitted Fine Reports
              </h2>
              {fines.map((fine) => (
                <article
                  key={fine.id}
                  className="bg-light-surface-container-lowest card-3d border border-light-outline-variant rounded-md p-gutter-md flex items-start justify-between gap-gutter-sm"
                >
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-label text-label-lg text-light-primary">
                        {fine.studentName}
                      </span>
                      <span className="font-mono text-mono-sm text-light-on-surface-variant">
                        {fine.studentId}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-full font-label text-label-sm ${
                          fine.approvalStatus === 'pending_approval'
                            ? 'bg-warning-container text-on-warning-container'
                            : fine.paymentStatus === 'Paid'
                              ? 'bg-light-secondary-container text-light-on-secondary-container'
                              : fine.approvalStatus === 'rejected' || fine.approvalStatus === 'waived'
                                ? 'bg-light-surface-container-high text-light-on-surface-variant'
                                : 'bg-light-tertiary-container text-light-on-tertiary-container'
                        }`}
                      >
                        {fine.approvalStatus === 'pending_approval'
                          ? 'AWAITING SECRETARY'
                          : `${fine.approvalStatus.toUpperCase()} • ${fine.paymentStatus.toUpperCase()}`}
                      </span>
                    </div>
                    <p className="font-body text-body-sm text-light-on-surface mt-1">
                      <strong>{fine.category}:</strong> {fine.reason}
                    </p>
                    <p className="font-body text-body-sm text-light-on-surface-variant mt-1">
                      {fine.dateLabel} • {fine.reportedByName}
                    </p>
                  </div>
                  <span className="font-mono text-mono-md text-light-primary tabular-nums shrink-0">
                    ₹{fine.amount}
                  </span>
                </article>
              ))}
            </section>
          </div>
        )}

        {/* TAB 3: MENU EDITOR */}
        {activeTab === 'menu' && (
          <section className="grid grid-cols-1 lg:grid-cols-12 gap-gutter-lg items-start">
            <form
              onSubmit={handleMenuSave}
              className="lg:col-span-6 bg-gradient-to-b from-light-surface-container-lowest to-light-surface-container-low card-3d border border-light-outline-variant rounded-md p-gutter-lg flex flex-col gap-gutter-md"
            >
              <h2 className="font-headline text-headline-md text-light-primary">
                Update Daily Mess Menu
              </h2>

              <label className="flex flex-col gap-1">
                <span className="font-label text-label-lg text-light-on-surface">Target Date</span>
                <select
                  value={editDate}
                  onChange={(e) => handleEditDateChange(e.target.value)}
                  className="px-3 py-2.5 rounded border border-light-outline-variant bg-light-surface-container-lowest font-mono text-mono-sm"
                >
                  <option value={ist.istDateStr}>
                    Today ({formatDisplayDate(ist.istDateStr)})
                  </option>
                  <option value={ist.tomorrowDateStr}>
                    Tomorrow ({formatDisplayDate(ist.tomorrowDateStr)})
                  </option>
                  {menus
                    .filter((m) => m.date > ist.tomorrowDateStr)
                    .map((m) => (
                      <option key={m.date} value={m.date}>
                        {formatDisplayDate(m.date)}
                      </option>
                    ))}
                </select>
              </label>

              <label className="flex flex-col gap-1">
                <span className="font-label text-label-lg text-light-on-surface">Lunch Menu</span>
                <input
                  type="text"
                  required
                  value={lunchMenuInput}
                  onChange={(e) => setLunchMenuInput(e.target.value)}
                  className="px-3 py-2.5 rounded border border-light-outline-variant bg-light-surface-container-lowest font-body text-body-md"
                />
              </label>

              <label className="flex flex-col gap-1">
                <span className="font-label text-label-lg text-light-on-surface">Dinner Menu</span>
                <input
                  type="text"
                  required
                  value={dinnerMenuInput}
                  onChange={(e) => setDinnerMenuInput(e.target.value)}
                  className="px-3 py-2.5 rounded border border-light-outline-variant bg-light-surface-container-lowest font-body text-body-md"
                />
              </label>

              <button
                type="submit"
                disabled={savingMenu}
                className="w-full min-h-[48px] py-2.5 px-4 rounded bg-gradient-to-b from-light-secondary to-light-on-secondary-container btn-3d-green text-light-on-secondary font-label text-label-lg"
              >
                {savingMenu ? 'Updating Menu...' : 'Save Mess Menu'}
              </button>
            </form>

            <div className="lg:col-span-6 flex flex-col gap-gutter-sm">
              <h2 className="font-headline text-headline-md text-light-primary">Scheduled Menus</h2>
              {menus.map((m) => (
                <article
                  key={m.date}
                  className="bg-light-surface-container-lowest card-3d border border-light-outline-variant rounded-md p-gutter-md flex flex-col gap-1"
                >
                  <span className="font-mono text-mono-sm text-light-secondary">
                    {formatDisplayDate(m.date)}
                  </span>
                  <p className="font-body text-body-sm text-light-on-surface">
                    <strong>Lunch:</strong> {m.lunchMenu}
                  </p>
                  <p className="font-body text-body-sm text-light-on-surface">
                    <strong>Dinner:</strong> {m.dinnerMenu}
                  </p>
                </article>
              ))}
            </div>
          </section>
        )}

        {/* TAB 4: NOTICES & ROTATION */}
        {activeTab === 'notices' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-gutter-lg items-start">
            <form
              onSubmit={handlePublishNotice}
              className="lg:col-span-5 bg-gradient-to-b from-light-surface-container-lowest to-light-surface-container-low card-3d border border-light-outline-variant rounded-md p-gutter-lg flex flex-col gap-gutter-md"
            >
              <h2 className="font-headline text-headline-md text-light-primary">
                Post Dining Notice
              </h2>
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-lg text-light-on-surface">Title</span>
                <input
                  type="text"
                  required
                  value={noticeTitle}
                  onChange={(e) => setNoticeTitle(e.target.value)}
                  placeholder="e.g. Serving Timing Update"
                  className="px-3 py-2.5 rounded border border-light-outline-variant bg-light-surface-container-lowest font-body text-body-md"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-lg text-light-on-surface">Priority</span>
                <select
                  value={noticePriority}
                  onChange={(e) => setNoticePriority(e.target.value as 'normal' | 'urgent')}
                  className="px-3 py-2.5 rounded border border-light-outline-variant bg-light-surface-container-lowest font-body text-body-md"
                >
                  <option value="normal">Normal Notice</option>
                  <option value="urgent">Urgent Notice</option>
                </select>
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-lg text-light-on-surface">Message</span>
                <textarea
                  rows={3}
                  required
                  value={noticeBody}
                  onChange={(e) => setNoticeBody(e.target.value)}
                  placeholder="Enter announcement details for students..."
                  className="px-3 py-2 rounded border border-light-outline-variant bg-light-surface-container-lowest font-body text-body-sm"
                />
              </label>
              <button
                type="submit"
                disabled={publishingNotice}
                className="w-full min-h-[48px] py-2.5 px-4 rounded bg-gradient-to-b from-light-primary-container to-light-primary btn-3d-navy text-light-on-primary font-label text-label-lg"
              >
                {publishingNotice ? 'Publishing...' : 'Publish Announcement'}
              </button>
            </form>

            <div className="lg:col-span-7 flex flex-col gap-gutter-md">
              <div className="flex flex-col gap-gutter-sm">
                <h2 className="font-headline text-headline-md text-light-primary">
                  Active Announcements
                </h2>
                {announcements.map((ann) => (
                  <article
                    key={ann.id}
                    className="bg-light-surface-container-lowest card-3d border border-light-outline-variant rounded-md p-gutter-md flex flex-col gap-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-label text-label-lg text-light-primary">{ann.title}</span>
                      <span className="font-body text-body-sm text-light-on-surface-variant">
                        {ann.dateLabel}
                      </span>
                    </div>
                    <p className="font-body text-body-sm text-light-on-surface-variant">{ann.body}</p>
                  </article>
                ))}
              </div>

              <div className="flex flex-col gap-gutter-sm">
                <h2 className="font-headline text-headline-md text-light-primary">
                  Active 4-Manager Cohort (2 Boys &amp; 2 Girls)
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-sm">
                  {activeRotations.map((slot) => (
                    <article
                      key={slot.rotationId}
                      className="bg-light-surface-container-lowest card-3d border border-light-outline-variant rounded-md p-gutter-md"
                    >
                      <p className="font-label text-label-sm text-light-secondary">
                        {slot.wing.toUpperCase()} • {slot.hostel}
                      </p>
                      <p className="font-title text-title-md text-light-primary">
                        {slot.managerName}
                      </p>
                      <p className="font-mono text-mono-sm text-light-on-surface-variant">
                        {slot.managerId} ({slot.studentRefId})
                      </p>
                    </article>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}
      </main>

      {/* Bottom Navigation Bar */}
      <nav
        aria-label="Manager Navigation"
        className="fixed bottom-0 left-0 right-0 z-20 bg-light-surface-container-lowest border-t border-light-outline-variant px-gutter-md py-gutter-sm"
      >
        <div className="max-w-5xl mx-auto grid grid-cols-4 gap-gutter-xs">
          {(
            [
              { id: 'headcount', icon: 'groups', label: 'Headcount' },
              { id: 'fines', icon: 'gavel', label: 'Report Fine' },
              { id: 'menu', icon: 'restaurant_menu', label: 'Menu' },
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
