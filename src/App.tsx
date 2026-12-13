import { useEffect, useRef, useState } from 'react';
import {
  browserLocalPersistence,
  browserSessionPersistence,
  getRedirectResult,
  onAuthStateChanged,
  sendPasswordResetEmail,
  setPersistence,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  signOut,
} from 'firebase/auth';
import type { User } from 'firebase/auth';
import type {
  Announcement,
  AuditLogEntry,
  DailyMenu,
  FinePayment,
  IstClockStatus,
  ManagerRotationSlot,
  MessRulesConfig,
  UserRole,
} from '../shared/types.ts';
import { LoginScreen } from './components/LoginScreen.tsx';
import { ManagerDashboard } from './components/ManagerDashboard.tsx';
import { SecretaryDashboard } from './components/SecretaryDashboard.tsx';
import { StudentDashboard } from './components/StudentDashboard.tsx';
import { registerFcmForUser } from './lib/fcm.ts';
import { auth, googleProvider } from './lib/firebase.ts';
import {
  computeClientIstStatus,
  DEFAULT_RULES,
  fetchServerTimeOffset,
} from './lib/istClock.ts';
import { formatUserFacingError, validatePortalId } from './lib/messValidation.ts';
import { initMobileShell, isCapacitorNative } from './lib/nativeBridge.ts';
import {
  deleteAnnouncementInFirestore,
  initializeUserAndSeedIfNeeded,
  mapPortalIdToAuthEmail,
  markNotificationRead,
  publishAnnouncementInFirestore,
  recordFinePaymentInFirestore,
  reviewFineInFirestore,
  rotateToNextMonthInFirestore,
  secretaryOverrideMealInFirestore,
  submitFineReportInFirestore,
  subscribeAllFinePayments,
  subscribeAllFineRecords,
  subscribeAllMealRecords,
  subscribeAnnouncements,
  subscribeAuditLogs,
  subscribeManagerRotations,
  subscribeMenus,
  subscribeStudentFinePayments,
  subscribeStudentFineRecords,
  subscribeStudentMealRecords,
  subscribeStudentsRoster,
  subscribeSystemSettings,
  subscribeUserNotifications,
  toggleMealInFirestore,
  updateDailyMenuInFirestore,
  updateRotationSlotInFirestore,
  updateSystemSettingsInFirestore,
} from './services/messFirestore.ts';
import type {
  FirestoreFineRecord,
  FirestoreMealRecord,
  FirestoreUserProfile,
  NotificationItem,
  StudentRecordItem,
} from './services/messFirestore.ts';

const SESSION_KEY = 'bckv_mess_portal_session';
const REDIRECT_META_KEY = 'bckv_pending_redirect_auth';
const DEMO_MASK = '••••••••••';

interface SavedSession {
  uid: string;
  role: UserRole;
  portalId: string;
}

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [activeProfile, setActiveProfile] = useState<FirestoreUserProfile | null>(null);

  const [loginLoading, setLoginLoading] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);

  const [rules, setRules] = useState<MessRulesConfig>(DEFAULT_RULES);
  const [serverOffsetMs, setServerOffsetMs] = useState<number>(0);
  const [ist, setIst] = useState<IstClockStatus>(() => computeClientIstStatus(DEFAULT_RULES, 0));

  const [mealRecords, setMealRecords] = useState<FirestoreMealRecord[]>([]);
  const [fines, setFines] = useState<FirestoreFineRecord[]>([]);
  const [finePayments, setFinePayments] = useState<FinePayment[]>([]);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [rotations, setRotations] = useState<ManagerRotationSlot[]>([]);
  const [menus, setMenus] = useState<DailyMenu[]>([]);
  const [roster, setRoster] = useState<StudentRecordItem[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);

  const [toast, setToast] = useState<{ msg: string; isError?: boolean } | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = (msg: string, isError = false) => {
    setToast({ msg, isError });
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
    }, 3500);
  };

  // Sync IST clock with authoritative server time
  useEffect(() => {
    let mounted = true;
    const sync = async () => {
      const offset = await fetchServerTimeOffset();
      if (mounted) {
        setServerOffsetMs(offset);
      }
    };
    void sync();
    const syncTimer = window.setInterval(() => void sync(), 30000);
    return () => {
      mounted = false;
      window.clearInterval(syncTimer);
    };
  }, []);

  // Tick live IST clock every second
  useEffect(() => {
    setIst(computeClientIstStatus(rules, serverOffsetMs));
    const timer = window.setInterval(() => {
      setIst(computeClientIstStatus(rules, serverOffsetMs));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [rules, serverOffsetMs]);

  // Initialize Capacitor Android shell (status bar, hardware back button) & handle redirect sign-in
  useEffect(() => {
    void initMobileShell();
    void (async () => {
      try {
        const redirectResult = await getRedirectResult(auth);
        const rawMeta = window.sessionStorage.getItem(REDIRECT_META_KEY);
        if (redirectResult?.user && rawMeta) {
          window.sessionStorage.removeItem(REDIRECT_META_KEY);
          const meta = JSON.parse(rawMeta) as {
            role: UserRole;
            portalId: string;
            keepSignedIn: boolean;
          };
          await completeSessionSetup(
            redirectResult.user,
            meta.role,
            meta.portalId,
            meta.keepSignedIn,
          );
        }
      } catch (err) {
        window.sessionStorage.removeItem(REDIRECT_META_KEY);
        setLoginError(formatUserFacingError(err, 'Unable to complete redirected sign-in.'));
      }
    })();
  }, []);

  // Auth state observer & automatic session restore
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      setAuthReady(true);

      if (!user) {
        setActiveProfile(null);
        return;
      }

      const rawSaved = window.localStorage.getItem(SESSION_KEY);
      if (rawSaved) {
        try {
          const parsed = JSON.parse(rawSaved) as SavedSession;
          if (parsed.uid === user.uid) {
            const profile = await initializeUserAndSeedIfNeeded(
              user,
              parsed.role,
              parsed.portalId,
              serverOffsetMs,
            );
            setActiveProfile(profile);
          } else {
            window.localStorage.removeItem(SESSION_KEY);
          }
        } catch (err) {
          window.localStorage.removeItem(SESSION_KEY);
          setActiveProfile(null);
          setLoginError(formatUserFacingError(err, 'Saved session expired or invalid. Please sign in again.'));
        }
      }
    });
    return unsubscribe;
  }, []);

  // Register FCM token & foreground message listener once signed in
  useEffect(() => {
    if (!firebaseUser || !activeProfile) return;
    void registerFcmForUser(firebaseUser.uid, (msg) => {
      showToast(`${msg.title}: ${msg.body}`);
    });
  }, [firebaseUser?.uid, activeProfile?.uid]);

  // Subscribe to Firestore collections only when authenticated and activeProfile is ready
  useEffect(() => {
    if (!authReady || !firebaseUser || !activeProfile) return;

    const unsubscribers: Array<() => void> = [
      subscribeSystemSettings(setRules),
      subscribeAnnouncements(setAnnouncements),
      subscribeManagerRotations(setRotations),
      subscribeMenus(setMenus),
      subscribeUserNotifications(firebaseUser.uid, setNotifications),
    ];

    if (activeProfile.role === 'student') {
      unsubscribers.push(
        subscribeStudentMealRecords(firebaseUser.uid, setMealRecords),
        subscribeStudentFineRecords(firebaseUser.uid, setFines),
        subscribeStudentFinePayments(firebaseUser.uid, setFinePayments),
      );
    } else {
      unsubscribers.push(
        subscribeStudentsRoster(setRoster),
        subscribeAllMealRecords(setMealRecords),
        subscribeAllFineRecords(setFines),
        subscribeAllFinePayments(setFinePayments),
      );
      if (activeProfile.role === 'secretary') {
        unsubscribers.push(subscribeAuditLogs(setAuditLogs));
      }
    }

    return () => {
      for (const unsub of unsubscribers) {
        unsub();
      }
    };
  }, [authReady, firebaseUser?.uid, activeProfile?.role, activeProfile?.portalId]);

  const completeSessionSetup = async (
    user: User,
    role: UserRole,
    portalId: string,
    keepSignedIn: boolean,
  ) => {
    const profile = await initializeUserAndSeedIfNeeded(user, role, portalId, serverOffsetMs);
    setActiveProfile(profile);
    if (keepSignedIn) {
      const saved: SavedSession = {
        uid: user.uid,
        role: profile.role,
        portalId: profile.portalId,
      };
      window.localStorage.setItem(SESSION_KEY, JSON.stringify(saved));
    } else {
      window.localStorage.removeItem(SESSION_KEY);
    }
    showToast(`Signed in as ${profile.name} (${profile.portalId}) via Firebase Auth.`);
  };

  const signInWithGoogleFallback = async (
    role: UserRole,
    portalId: string,
    keepSignedIn: boolean,
  ): Promise<User | null> => {
    try {
      const result = await signInWithPopup(auth, googleProvider);
      return result.user;
    } catch (popupErr: unknown) {
      const code =
        typeof popupErr === 'object' && popupErr !== null && 'code' in popupErr
          ? String((popupErr as { code: unknown }).code)
          : '';
      if (
        isCapacitorNative() ||
        code === 'auth/popup-blocked' ||
        code === 'auth/operation-not-supported-in-this-environment'
      ) {
        window.sessionStorage.setItem(
          REDIRECT_META_KEY,
          JSON.stringify({ role, portalId, keepSignedIn }),
        );
        await signInWithRedirect(auth, googleProvider);
        return null;
      }
      throw popupErr;
    }
  };

  const handleLogin = async (
    role: UserRole,
    portalId: string,
    password: string,
    keepSignedIn: boolean,
  ) => {
    setLoginError(null);
    setLoginLoading(true);
    try {
      const idCheck = validatePortalId(portalId, role);
      if (!idCheck.valid) {
        throw new Error(idCheck.error || 'Invalid Portal ID.');
      }

      await setPersistence(
        auth,
        keepSignedIn ? browserLocalPersistence : browserSessionPersistence,
      );

      const cleanPassword = password.trim();
      if (cleanPassword && cleanPassword !== DEMO_MASK) {
        const mappedEmail = mapPortalIdToAuthEmail(idCheck.normalized);
        const cred = await signInWithEmailAndPassword(auth, mappedEmail, cleanPassword);
        await completeSessionSetup(cred.user, role, idCheck.normalized, keepSignedIn);
        return;
      }

      let currentUser = auth.currentUser;
      if (!currentUser) {
        currentUser = await signInWithGoogleFallback(role, idCheck.normalized, keepSignedIn);
        if (!currentUser) return;
      }
      await completeSessionSetup(currentUser, role, idCheck.normalized, keepSignedIn);
    } catch (err) {
      setLoginError(formatUserFacingError(err, 'Authentication failed.'));
    } finally {
      setLoginLoading(false);
    }
  };

  const handleGoogleLogin = async (role: UserRole, portalId: string, keepSignedIn: boolean) => {
    setLoginError(null);
    setLoginLoading(true);
    try {
      const idCheck = validatePortalId(portalId, role);
      if (!idCheck.valid) {
        throw new Error(idCheck.error || 'Invalid Portal ID.');
      }

      await setPersistence(
        auth,
        keepSignedIn ? browserLocalPersistence : browserSessionPersistence,
      );

      let currentUser = auth.currentUser;
      if (!currentUser) {
        currentUser = await signInWithGoogleFallback(role, idCheck.normalized, keepSignedIn);
        if (!currentUser) return;
      }
      await completeSessionSetup(currentUser, role, idCheck.normalized, keepSignedIn);
    } catch (err) {
      setLoginError(formatUserFacingError(err, 'Google Sign-In failed.'));
    } finally {
      setLoginLoading(false);
    }
  };

  const handleResetPassword = async (portalId: string) => {
    setLoginError(null);
    setLoginLoading(true);
    try {
      const idCheck = validatePortalId(portalId);
      if (!idCheck.valid) {
        throw new Error(idCheck.error || 'Enter a valid Portal ID.');
      }
      const mappedEmail = mapPortalIdToAuthEmail(idCheck.normalized);
      await sendPasswordResetEmail(auth, mappedEmail);
      showToast(`Password reset email sent to ${mappedEmail}.`);
    } catch (err) {
      setLoginError(formatUserFacingError(err, 'Unable to send password reset email.'));
    } finally {
      setLoginLoading(false);
    }
  };

  const handleSwitchGoogleAccount = async () => {
    setLoginError(null);
    setLoginLoading(true);
    try {
      await signOut(auth);
      window.localStorage.removeItem(SESSION_KEY);
      const result = await signInWithPopup(auth, googleProvider);
      setFirebaseUser(result.user);
      showToast(`Switched Google account to ${result.user.email || 'verified user'}.`);
    } catch (err) {
      setLoginError(formatUserFacingError(err, 'Unable to switch Google account.'));
    } finally {
      setLoginLoading(false);
    }
  };

  const handleSignOut = async () => {
    window.localStorage.removeItem(SESSION_KEY);
    setActiveProfile(null);
    setMealRecords([]);
    setFines([]);
    setFinePayments([]);
    setAuditLogs([]);
    setNotifications([]);
    await signOut(auth);
    showToast('Signed out of Smart Mess Controller.');
  };

  const handleToggleMeal = async (
    dateStr: string,
    mealType: 'lunch' | 'dinner',
    nextValue: boolean,
  ) => {
    if (!activeProfile) return;
    try {
      const msg = await toggleMealInFirestore({
        profile: activeProfile,
        dateStr,
        mealType,
        nextValue,
        rules,
        serverOffsetMs,
      });
      showToast(msg);
    } catch (err) {
      showToast(formatUserFacingError(err, 'Meal toggle rejected by server.'), true);
    }
  };

  const handleRecordPayment = async (params: {
    fine: FirestoreFineRecord;
    amount: number;
    paymentRef: string;
    method: FinePayment['method'];
  }) => {
    if (!activeProfile) return;
    try {
      const msg = await recordFinePaymentInFirestore({
        actor: activeProfile,
        fine: params.fine,
        amount: params.amount,
        paymentRef: params.paymentRef,
        method: params.method,
      });
      showToast(msg);
    } catch (err) {
      showToast(formatUserFacingError(err, 'Failed to record fine payment.'), true);
    }
  };

  const handleMarkNotificationRead = async (id: string) => {
    await markNotificationRead(id);
  };

  const handleMarkAllNotificationsRead = async () => {
    await Promise.all(notifications.filter((n) => !n.read).map((n) => markNotificationRead(n.id)));
  };

  if (!authReady) {
    return (
      <div className="min-h-screen bg-light-surface flex items-center justify-center p-4">
        <div className="bg-light-surface-container-lowest card-3d border border-light-outline-variant rounded-md px-6 py-5 flex items-center gap-3">
          <span className="material-symbols-outlined text-light-secondary animate-spin">sync</span>
          <span className="font-label text-label-lg text-light-primary">
            Connecting to BCKV Smart Mess Firebase...
          </span>
        </div>
      </div>
    );
  }

  return (
    <>
      {!activeProfile ? (
        <LoginScreen
          ist={ist}
          firebaseUser={firebaseUser}
          loading={loginLoading}
          errorMessage={loginError}
          onLogin={handleLogin}
          onGoogleLogin={handleGoogleLogin}
          onResetPassword={handleResetPassword}
          onSwitchGoogleAccount={handleSwitchGoogleAccount}
        />
      ) : activeProfile.role === 'student' ? (
        <StudentDashboard
          profile={activeProfile}
          ist={ist}
          rules={rules}
          mealRecords={mealRecords}
          fines={fines}
          finePayments={finePayments}
          announcements={announcements}
          rotations={rotations}
          menus={menus}
          notifications={notifications}
          onToggleMeal={handleToggleMeal}
          onRecordPayment={handleRecordPayment}
          onMarkNotificationRead={handleMarkNotificationRead}
          onMarkAllNotificationsRead={handleMarkAllNotificationsRead}
          onSignOut={handleSignOut}
        />
      ) : activeProfile.role === 'manager' ? (
        <ManagerDashboard
          profile={activeProfile}
          ist={ist}
          rules={rules}
          roster={roster}
          mealRecords={mealRecords}
          fines={fines}
          announcements={announcements}
          rotations={rotations}
          menus={menus}
          notifications={notifications}
          onSubmitFine={async ({ student, category, reason, amount }) => {
            try {
              const msg = await submitFineReportInFirestore({
                reporter: activeProfile,
                student,
                category,
                reason,
                amount,
                serverOffsetMs,
              });
              showToast(msg);
            } catch (err) {
              showToast(formatUserFacingError(err, 'Unable to submit fine.'), true);
            }
          }}
          onUpdateMenu={async (date, lunchMenu, dinnerMenu) => {
            try {
              await updateDailyMenuInFirestore({
                date,
                lunchMenu,
                dinnerMenu,
                updatedBy: `${activeProfile.name} (${activeProfile.portalId})`,
              });
              showToast(`Updated mess menu for ${date}.`);
            } catch (err) {
              showToast(formatUserFacingError(err, 'Unable to save menu.'), true);
            }
          }}
          onPublishAnnouncement={async (title, body, priority) => {
            try {
              await publishAnnouncementInFirestore({
                author: activeProfile,
                title,
                body,
                priority,
                serverOffsetMs,
              });
              showToast(`Published notice "${title}".`);
            } catch (err) {
              showToast(formatUserFacingError(err, 'Unable to publish notice.'), true);
            }
          }}
          onMarkNotificationRead={handleMarkNotificationRead}
          onMarkAllNotificationsRead={handleMarkAllNotificationsRead}
          onSignOut={handleSignOut}
        />
      ) : (
        <SecretaryDashboard
          profile={activeProfile}
          ist={ist}
          rules={rules}
          roster={roster}
          mealRecords={mealRecords}
          fines={fines}
          finePayments={finePayments}
          announcements={announcements}
          rotations={rotations}
          auditLogs={auditLogs}
          notifications={notifications}
          onReviewFine={async ({ fine, decision, modifiedAmount, reviewNote }) => {
            try {
              const msg = await reviewFineInFirestore({
                secretary: activeProfile,
                fine,
                decision,
                modifiedAmount,
                reviewNote,
              });
              showToast(msg);
            } catch (err) {
              showToast(formatUserFacingError(err, 'Unable to review fine.'), true);
            }
          }}
          onRecordPayment={handleRecordPayment}
          onUpdateRotation={async ({ slot, newStudent, active }) => {
            try {
              await updateRotationSlotInFirestore({
                secretary: activeProfile,
                slot,
                newStudent,
                active,
              });
              showToast(`Updated rotation slot ${slot.slotId}.`);
            } catch (err) {
              showToast(formatUserFacingError(err, 'Unable to update rotation.'), true);
            }
          }}
          onRotateNextMonth={async ({
            nextMonthKey,
            nextMonthLabel,
            nextEndDate,
            nextExpiresLabel,
            appointments,
          }) => {
            try {
              await rotateToNextMonthInFirestore({
                secretary: activeProfile,
                currentRotations: rotations,
                nextMonthKey,
                nextMonthLabel,
                nextEndDate,
                nextExpiresLabel,
                appointments,
              });
              showToast(`Activated 4-manager cohort for ${nextMonthLabel}.`);
            } catch (err) {
              showToast(formatUserFacingError(err, 'Monthly rotation failed.'), true);
            }
          }}
          onOverrideMeal={async ({ student, dateStr, lunch, dinner, reason }) => {
            try {
              const msg = await secretaryOverrideMealInFirestore({
                secretary: activeProfile,
                student,
                dateStr,
                lunch,
                dinner,
                reason,
              });
              showToast(msg);
            } catch (err) {
              showToast(formatUserFacingError(err, 'Override failed.'), true);
            }
          }}
          onPublishAnnouncement={async (title, body, priority) => {
            try {
              await publishAnnouncementInFirestore({
                author: activeProfile,
                title,
                body,
                priority,
                serverOffsetMs,
              });
              showToast(`Broadcast announcement "${title}".`);
            } catch (err) {
              showToast(formatUserFacingError(err, 'Unable to publish.'), true);
            }
          }}
          onDeleteAnnouncement={async (id) => {
            try {
              await deleteAnnouncementInFirestore(id);
              showToast('Announcement removed.');
            } catch (err) {
              showToast(formatUserFacingError(err, 'Unable to delete.'), true);
            }
          }}
          onSaveRules={async (nextRules) => {
            try {
              await updateSystemSettingsInFirestore(activeProfile, nextRules);
              showToast('IST cutoff & mess tariff rules saved to Firestore.');
            } catch (err) {
              showToast(formatUserFacingError(err, 'Unable to save rules.'), true);
            }
          }}
          onMarkNotificationRead={handleMarkNotificationRead}
          onMarkAllNotificationsRead={handleMarkAllNotificationsRead}
          onSignOut={handleSignOut}
        />
      )}

      {/* Interactive Confirmation Toast */}
      {toast && (
        <div
          role="status"
          className={`fixed bottom-20 left-4 right-4 max-w-xl mx-auto z-40 card-3d px-gutter-md py-gutter-sm rounded-md flex items-center justify-between gap-gutter-sm ${
            toast.isError
              ? 'bg-light-error-container text-light-on-error-container border border-light-error'
              : 'bg-gradient-to-r from-light-primary-container to-light-primary text-light-on-primary'
          }`}
        >
          <div className="flex items-center gap-gutter-sm">
            <span
              className={`material-symbols-outlined text-title-md shrink-0 ${
                toast.isError ? 'text-light-error' : 'text-light-secondary-container'
              }`}
              aria-hidden="true"
            >
              {toast.isError ? 'error' : 'check_circle'}
            </span>
            <span className="font-body text-body-sm">{toast.msg}</span>
          </div>
          <button
            type="button"
            onClick={() => setToast(null)}
            aria-label="Dismiss message"
            className="text-current opacity-80 hover:opacity-100"
          >
            <span className="material-symbols-outlined text-body-md">close</span>
          </button>
        </div>
      )}
    </>
  );
}
