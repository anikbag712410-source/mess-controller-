import { useState } from 'react';
import type { FormEvent } from 'react';
import type { User } from 'firebase/auth';
import type { IstClockStatus, UserRole } from '../../shared/types.ts';
import { validatePortalId } from '../lib/messValidation.ts';
import { usePWAInstall } from '../lib/usePWAInstall.ts';

interface RoleConfig {
  title: string;
  subtitle: string;
  badge: string;
  idLabel: string;
  idPlaceholder: string;
  idValue: string;
  idHint: string;
  btnLabel: string;
  presets: Array<{ id: string; label: string }>;
}

const ROLE_CONFIG: Record<UserRole, RoleConfig> = {
  student: {
    title: 'Student Login',
    subtitle: 'Toggle Lunch & Dinner meals and track your fines.',
    badge: 'HOSTEL PORTAL',
    idLabel: 'Student ID',
    idPlaceholder: 'BCKV-AG-23041',
    idValue: 'BCKV-AG-23041',
    idHint: 'Issued by BCKV Burdwan Hostel Office',
    btnLabel: 'Sign In as Student',
    presets: [
      { id: 'BCKV-AG-23041', label: 'Anirban Sen (Hostel 2)' },
      { id: 'BCKV-AG-23018', label: 'Subhajit Mondal (Hostel 1)' },
      { id: 'BCKV-HT-23007', label: 'Rituparna Das (Ladies Hostel)' },
    ],
  },
  manager: {
    title: 'Mess Manager Login',
    subtitle: 'Active Dec 2026 rotation (2 Boys, 2 Girls).',
    badge: 'MONTHLY ROTATION',
    idLabel: 'Manager ID',
    idPlaceholder: 'MGR-B1-DEC26',
    idValue: 'MGR-B1-DEC26',
    idHint: 'Auto-expires on 31 Dec 2026 at 11:59 PM IST',
    btnLabel: 'Sign In as Mess Manager',
    presets: [
      { id: 'MGR-B1-DEC26', label: 'Arnab Mukherjee (Boys H1)' },
      { id: 'MGR-B2-DEC26', label: 'Koushik Pal (Boys H2)' },
      { id: 'MGR-G1-DEC26', label: 'Sreemoyee Roy (Girls LH)' },
      { id: 'MGR-G2-DEC26', label: 'Ananya Biswas (Girls LH)' },
    ],
  },
  secretary: {
    title: 'Mess Secretary Login',
    subtitle: 'Full authority over approvals, rotation, and rules.',
    badge: 'ADMIN AUTHORITY',
    idLabel: 'Secretary ID',
    idPlaceholder: 'SEC-BCKV-01',
    idValue: 'SEC-BCKV-01',
    idHint: 'Requires institutional Secretary credentials',
    btnLabel: 'Sign In as Mess Secretary',
    presets: [{ id: 'SEC-BCKV-01', label: 'Prof. Subrata Chakraborty' }],
  },
};

interface LoginScreenProps {
  ist: IstClockStatus;
  firebaseUser: User | null;
  loading: boolean;
  errorMessage: string | null;
  onLogin: (
    role: UserRole,
    portalId: string,
    password: string,
    keepSignedIn: boolean,
  ) => Promise<void>;
  onGoogleLogin: (role: UserRole, portalId: string, keepSignedIn: boolean) => Promise<void>;
  onResetPassword: (portalId: string) => Promise<void>;
  onSwitchGoogleAccount: () => Promise<void>;
}

export function LoginScreen({
  ist,
  firebaseUser,
  loading,
  errorMessage,
  onLogin,
  onGoogleLogin,
  onResetPassword,
  onSwitchGoogleAccount,
}: LoginScreenProps) {
  const [role, setRole] = useState<UserRole>('student');
  const [portalId, setPortalId] = useState<string>(ROLE_CONFIG.student.idValue);
  const [password, setPassword] = useState<string>('••••••••••');
  const [showPassword, setShowPassword] = useState(false);
  const [keepSignedIn, setKeepSignedIn] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const { isInstallable, isIOS, install } = usePWAInstall();

  const cfg = ROLE_CONFIG[role];

  const handleSwitchRole = (nextRole: UserRole) => {
    setRole(nextRole);
    setPortalId(ROLE_CONFIG[nextRole].idValue);
    setNotice(null);
    setLocalError(null);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setNotice(null);
    setLocalError(null);
    const idCheck = validatePortalId(portalId, role);
    if (!idCheck.valid) {
      setLocalError(idCheck.error || 'Please enter a valid institutional Portal ID.');
      return;
    }
    await onLogin(role, idCheck.normalized, password, keepSignedIn);
  };

  const handleForgotPassword = async () => {
    setNotice(null);
    setLocalError(null);
    const idCheck = validatePortalId(portalId, role);
    if (!idCheck.valid) {
      setLocalError(idCheck.error || 'Enter a valid institutional Portal ID first.');
      return;
    }
    await onResetPassword(idCheck.normalized);
    setNotice(
      `If ${idCheck.normalized} has an Email/Password account enabled, a reset email has been dispatched via Firebase Auth. Otherwise contact SEC-BCKV-01.`,
    );
  };

  return (
    <div className="min-h-screen flex flex-col bg-light-surface text-light-on-surface">
      {/* Institutional Dark Navy-to-Green Gradient Header */}
      <header className="bg-gradient-to-br from-light-primary via-light-primary-container to-light-secondary header-3d text-light-on-primary px-gutter-lg pt-gutter-xl pb-gutter-xl rounded-b-lg">
        <div className="max-w-5xl mx-auto w-full flex flex-col gap-gutter-lg sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-gutter-sm">
            <div className="w-11 h-11 rounded-md bg-gradient-to-br from-light-secondary to-light-on-secondary-container icon-3d flex items-center justify-center text-light-on-secondary shrink-0">
              <span className="material-symbols-outlined text-headline-lg-mobile" aria-hidden="true">
                restaurant
              </span>
            </div>
            <div>
              <p className="font-label text-label-sm text-light-on-primary-container uppercase tracking-wider">
                BCKV Burdwan
              </p>
              <h1 className="font-headline text-headline-lg-mobile sm:text-headline-lg text-light-on-primary">
                SMART MESS CONTROLLER
              </h1>
            </div>
          </div>

          {/* Live IST Server Time Pill */}
          <div className="inline-flex items-center gap-gutter-sm px-gutter-md py-gutter-xs rounded-full bg-light-primary text-light-on-primary-container border border-light-tertiary self-start sm:self-auto">
            <span
              className="material-symbols-outlined text-body-md text-light-secondary-container"
              aria-hidden="true"
            >
              schedule
            </span>
            <span className="font-mono text-mono-sm tabular-nums text-light-on-primary whitespace-nowrap">
              {ist.formattedFull}
            </span>
          </div>
        </div>
      </header>

      {/* Main Auth Container */}
      <main className="flex-1 w-full max-w-5xl mx-auto px-gutter-lg py-gutter-xl grid grid-cols-1 lg:grid-cols-12 gap-gutter-xl items-start">
        <div className="lg:col-span-7 flex flex-col gap-gutter-lg">
          {/* Role Selector Tabs */}
          <section aria-label="Select login role" className="flex flex-col gap-gutter-sm">
            <p className="font-label text-label-lg text-light-on-surface">Select Portal Role</p>
            <div
              className="grid grid-cols-3 gap-gutter-xs p-gutter-xs rounded-md bg-light-surface-container border border-light-outline-variant"
              role="tablist"
            >
              {(['student', 'manager', 'secretary'] as UserRole[]).map((r) => {
                const active = role === r;
                const label = r === 'student' ? 'Student' : r === 'manager' ? 'Mess Manager' : 'Secretary';
                return (
                  <button
                    key={r}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => handleSwitchRole(r)}
                    className={`min-h-[44px] py-gutter-sm px-gutter-xs rounded font-label text-label-sm text-center transition-colors duration-150 whitespace-nowrap truncate ${
                      active
                        ? 'bg-light-primary text-light-on-primary'
                        : 'text-light-on-surface-variant hover:bg-light-surface-container-high'
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </section>

          {/* Login Card */}
          <article className="bg-gradient-to-b from-light-surface-container-lowest to-light-surface-container-low card-3d border border-light-outline-variant rounded-md p-gutter-lg flex flex-col gap-gutter-lg">
            <header className="flex items-start justify-between gap-gutter-sm">
              <div>
                <h2 className="font-headline text-headline-md text-light-primary">{cfg.title}</h2>
                <p className="font-body text-body-sm text-light-on-surface-variant">{cfg.subtitle}</p>
              </div>
              <span
                role="status"
                className="inline-flex items-center px-gutter-sm py-gutter-xs rounded-full bg-light-secondary-container text-light-on-secondary-container font-label text-label-sm shrink-0 whitespace-nowrap"
              >
                {cfg.badge}
              </span>
            </header>

            <form onSubmit={handleSubmit} className="flex flex-col gap-gutter-md">
              {/* ID Input */}
              <label className="flex flex-col gap-gutter-xs">
                <span className="font-label text-label-lg text-light-on-surface">{cfg.idLabel}</span>
                <input
                  type="text"
                  required
                  value={portalId}
                  onChange={(e) => setPortalId(e.target.value)}
                  placeholder={cfg.idPlaceholder}
                  aria-describedby="id-hint"
                  className="w-full px-gutter-md py-gutter-md rounded border border-light-outline-variant bg-light-surface-container-lowest text-light-on-surface font-mono text-mono-md placeholder:text-light-on-surface-variant focus:border-light-primary focus:ring-1 focus:ring-light-primary outline-none"
                />
                <span id="id-hint" className="font-body text-body-sm text-light-on-surface-variant">
                  {cfg.idHint}
                </span>
              </label>

              {/* Quick Institutional ID Selector */}
              {cfg.presets.length > 1 && (
                <div className="flex flex-wrap items-center gap-gutter-xs">
                  <span className="font-body text-body-sm text-light-on-surface-variant mr-1">
                    Roster IDs:
                  </span>
                  {cfg.presets.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setPortalId(p.id)}
                      className={`px-2 py-1 rounded text-body-sm font-mono border transition-colors ${
                        portalId.toUpperCase() === p.id
                          ? 'bg-light-tertiary-container border-light-primary text-light-primary font-semibold'
                          : 'bg-light-surface-container-lowest border-light-outline-variant text-light-on-surface-variant hover:text-light-primary'
                      }`}
                    >
                      {p.id}
                    </button>
                  ))}
                </div>
              )}

              {/* Password Input */}
              <label className="flex flex-col gap-gutter-xs">
                <span className="font-label text-label-lg text-light-on-surface">Password</span>
                <div className="relative flex items-center">
                  <span
                    aria-hidden="true"
                    className="material-symbols-outlined absolute left-3 text-light-on-surface-variant text-title-md"
                  >
                    lock
                  </span>
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter password"
                    autoComplete="current-password"
                    className="w-full pl-10 pr-10 py-gutter-md rounded border border-light-outline-variant bg-light-surface-container-lowest text-light-on-surface font-body text-body-md placeholder:text-light-on-surface-variant focus:border-light-primary focus:ring-1 focus:ring-light-primary outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label="Toggle password visibility"
                    className="absolute right-3 min-w-[32px] min-h-[32px] flex items-center justify-center text-light-on-surface-variant hover:text-light-primary"
                  >
                    <span className="material-symbols-outlined text-title-md">
                      {showPassword ? 'visibility_off' : 'visibility'}
                    </span>
                  </button>
                </div>
              </label>

              <div className="flex items-center justify-between gap-gutter-sm">
                <label className="inline-flex items-center gap-gutter-sm cursor-pointer">
                  <input
                    type="checkbox"
                    checked={keepSignedIn}
                    onChange={(e) => setKeepSignedIn(e.target.checked)}
                    className="rounded border-light-outline-variant text-light-secondary focus:ring-light-secondary"
                  />
                  <span className="font-body text-body-sm text-light-on-surface-variant">
                    Keep me signed in
                  </span>
                </label>
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => void handleForgotPassword()}
                  className="font-label text-label-sm text-light-primary hover:underline whitespace-nowrap disabled:opacity-50"
                >
                  Forgot Password?
                </button>
              </div>

              {/* Primary CTA */}
              <button
                type="submit"
                disabled={loading}
                className="w-full min-h-[48px] inline-flex items-center justify-center gap-gutter-sm px-gutter-xl py-gutter-md rounded bg-gradient-to-b from-light-primary-container to-light-primary btn-3d-navy text-light-on-primary font-label text-label-lg transition-transform duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary focus-visible:ring-offset-2 disabled:opacity-60"
              >
                <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                  {loading ? 'sync' : 'verified_user'}
                </span>
                <span>{loading ? 'Verifying with Firebase...' : cfg.btnLabel}</span>
              </button>

              {/* Firebase Google Auth button & session line */}
              <button
                type="button"
                disabled={loading}
                onClick={() => {
                  setNotice(null);
                  setLocalError(null);
                  const idCheck = validatePortalId(portalId, role);
                  if (!idCheck.valid) {
                    setLocalError(idCheck.error || 'Please enter a valid institutional Portal ID.');
                    return;
                  }
                  void onGoogleLogin(role, idCheck.normalized, keepSignedIn);
                }}
                className="w-full min-h-[44px] inline-flex items-center justify-center gap-gutter-sm px-gutter-md py-gutter-sm rounded border border-light-outline-variant bg-gradient-to-b from-light-surface-container-lowest to-light-surface-container-low btn-3d-white text-light-primary font-label text-label-sm"
              >
                <span className="material-symbols-outlined text-title-md text-light-secondary" aria-hidden="true">
                  passkey
                </span>
                <span>Continue with Google (Firebase Auth)</span>
              </button>

              <div className="pt-gutter-xs border-t border-light-outline-variant flex items-center justify-between gap-gutter-sm text-body-sm text-light-on-surface-variant">
                <span className="truncate">
                  {firebaseUser
                    ? `Firebase Auth: ${firebaseUser.email}`
                    : 'ID + Password maps to Firebase Email/Password or Google Auth'}
                </span>
                {firebaseUser && (
                  <button
                    type="button"
                    onClick={() => void onSwitchGoogleAccount()}
                    className="font-label text-label-sm text-light-primary hover:underline shrink-0 whitespace-nowrap"
                  >
                    Switch Account
                  </button>
                )}
              </div>
            </form>
          </article>

          {/* Feedback Toast / Error Banner */}
          {(notice || errorMessage || localError) && (
            <div
              role="status"
              className={`px-gutter-md py-gutter-sm rounded-md flex items-center gap-gutter-sm card-3d ${
                errorMessage || localError
                  ? 'bg-light-error-container text-light-on-error-container border border-light-error'
                  : 'bg-light-primary-container text-light-on-primary'
              }`}
            >
              <span
                className={`material-symbols-outlined text-title-md shrink-0 ${
                  errorMessage || localError ? 'text-light-error' : 'text-light-secondary-container'
                }`}
                aria-hidden="true"
              >
                {errorMessage || localError ? 'warning' : 'info'}
              </span>
              <span className="font-body text-body-sm">{errorMessage || localError || notice}</span>
            </div>
          )}
        </div>

        {/* Right Column: Institutional Rules & Cutoff Summary */}
        <div className="lg:col-span-5 flex flex-col gap-gutter-lg">
          <section className="bg-light-surface-container-low border border-light-outline-variant rounded-md p-gutter-md flex flex-col gap-gutter-sm">
            <div className="flex items-center gap-gutter-sm">
              <span className="material-symbols-outlined text-light-secondary text-title-md" aria-hidden="true">
                verified_user
              </span>
              <h3 className="font-label text-label-lg text-light-on-surface">
                Server-Verified IST Cutoffs
              </h3>
            </div>
            <div className="grid grid-cols-2 gap-gutter-sm">
              <div className="bg-light-surface-container-lowest rounded p-gutter-sm border border-light-outline-variant">
                <p className="font-label text-label-sm text-light-on-surface-variant">Lunch Cutoff</p>
                <p className="font-mono text-mono-sm text-light-primary tabular-nums">
                  Prev Day 10:30 PM
                </p>
              </div>
              <div className="bg-light-surface-container-lowest rounded p-gutter-sm border border-light-outline-variant">
                <p className="font-label text-label-sm text-light-on-surface-variant">Dinner Cutoff</p>
                <p className="font-mono text-mono-sm text-light-primary tabular-nums">
                  Same Day 04:00 PM
                </p>
              </div>
            </div>
            <p className="font-body text-body-sm text-light-on-surface-variant">
              Deadlines are enforced server-side in IST via Cloud Firestore security rules and server
              time verification. Monthly rotation: 2 Boys &amp; 2 Girls Mess Managers appointed by the
              Secretary.
            </p>
          </section>

          <section className="bg-gradient-to-b from-light-surface-container-lowest to-light-surface-container-low card-3d border border-light-outline-variant rounded-md p-gutter-md flex flex-col gap-gutter-sm">
            <div className="flex items-center justify-between">
              <h3 className="font-label text-label-lg text-light-primary">
                Live Meal Lock Status (IST)
              </h3>
              <span className="font-mono text-mono-sm text-light-on-surface-variant tabular-nums">
                {ist.formattedTimeShort}
              </span>
            </div>
            <div className="flex flex-col gap-gutter-xs text-body-sm">
              <div className="flex items-center justify-between py-2 border-b border-light-outline-variant">
                <span className="text-light-on-surface">
                  Lunch ({ist.lunchCardDateBadge})
                </span>
                <span
                  className={`font-label text-label-sm px-2 py-0.5 rounded-full ${
                    ist.lunchLocked
                      ? 'bg-light-error-container text-light-on-error-container'
                      : 'bg-light-secondary-container text-light-on-secondary-container'
                  }`}
                >
                  {ist.lunchLocked ? 'LOCKED' : 'OPEN'}
                </span>
              </div>
              <div className="flex items-center justify-between py-2">
                <span className="text-light-on-surface">
                  Dinner ({ist.dinnerCardDateBadge})
                </span>
                <span
                  className={`font-label text-label-sm px-2 py-0.5 rounded-full ${
                    ist.dinnerLocked
                      ? 'bg-light-error-container text-light-on-error-container'
                      : 'bg-light-secondary-container text-light-on-secondary-container'
                  }`}
                >
                  {ist.dinnerLocked ? 'LOCKED' : 'OPEN'}
                </span>
              </div>
            </div>
            {(isInstallable || isIOS) && (
              <div className="pt-gutter-sm border-t border-light-outline-variant">
                {isInstallable ? (
                  <button
                    type="button"
                    onClick={() => void install()}
                    className="w-full min-h-[40px] inline-flex items-center justify-center gap-gutter-xs px-gutter-md py-gutter-xs rounded bg-light-secondary text-light-on-secondary font-label text-label-sm btn-3d-green"
                  >
                    <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                      install_mobile
                    </span>
                    <span>Install Smart Mess App</span>
                  </button>
                ) : (
                  <p className="font-body text-body-sm text-light-on-surface-variant">
                    iPhone/iPad: Tap Share → Add to Home Screen to install Smart Mess.
                  </p>
                )}
              </div>
            )}
          </section>
        </div>
      </main>
    </div>
  );
}
