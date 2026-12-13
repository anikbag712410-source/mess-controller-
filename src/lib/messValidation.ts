import type {
  FineApprovalStatus,
  FineCategory,
  FinePaymentStatus,
  ManagerRotationSlot,
  MessRulesConfig,
  UserRole,
} from '../../shared/types.ts';
import { computeClientIstStatus, DEFAULT_RULES, formatBadgeDate } from './istClock.ts';

export const PORTAL_ID_REGEX = /^[A-Z0-9_-]{3,32}$/;

export const VALID_FINE_CATEGORIES: readonly FineCategory[] = [
  'Late meal cancellation',
  'Food wastage',
  'Mess rule violations',
  'Other violations',
] as const;

export function normalizePortalId(rawId: string): string {
  return rawId.trim().toUpperCase();
}

export function validatePortalId(rawId: string, expectedRole?: UserRole): {
  valid: boolean;
  normalized: string;
  error?: string;
} {
  const normalized = normalizePortalId(rawId);
  if (!normalized) {
    return { valid: false, normalized, error: 'Please enter your institutional Portal ID.' };
  }
  if (!PORTAL_ID_REGEX.test(normalized)) {
    return {
      valid: false,
      normalized,
      error:
        'Invalid Portal ID format. Use 3–32 uppercase letters, digits, hyphens, or underscores (e.g., BCKV-AG-23041).',
    };
  }
  if (expectedRole === 'student' && (normalized.startsWith('MGR-') || normalized.startsWith('SEC-'))) {
    return {
      valid: false,
      normalized,
      error: `ID "${normalized}" belongs to a Manager/Secretary account. Switch to the matching role tab.`,
    };
  }
  if (expectedRole === 'manager' && (normalized.startsWith('BCKV-') || normalized.startsWith('SEC-'))) {
    return {
      valid: false,
      normalized,
      error: `ID "${normalized}" is not a Mess Manager rotation ID. Select the Student or Secretary tab.`,
    };
  }
  if (expectedRole === 'secretary' && (normalized.startsWith('BCKV-') || normalized.startsWith('MGR-'))) {
    return {
      valid: false,
      normalized,
      error: `ID "${normalized}" does not have Mess Secretary authority.`,
    };
  }
  return { valid: true, normalized };
}

export function verifyRoleAndAccountStatus(params: {
  isBootstrapAdmin: boolean;
  requestedRole: UserRole;
  storedRole?: UserRole;
  accountActive?: boolean;
  managerSlot?: ManagerRotationSlot | null;
  istDateStr: string;
}): { allowed: boolean; resolvedRole: UserRole; error?: string } {
  const { isBootstrapAdmin, requestedRole, storedRole, accountActive, managerSlot, istDateStr } =
    params;

  if (accountActive === false && !isBootstrapAdmin) {
    return {
      allowed: false,
      resolvedRole: storedRole || 'student',
      error:
        'Your institutional account has been deactivated. Contact the Mess Secretary (SEC-BCKV-01).',
    };
  }

  if (isBootstrapAdmin) {
    return { allowed: true, resolvedRole: requestedRole };
  }

  if (!storedRole) {
    if (requestedRole !== 'student') {
      return {
        allowed: false,
        resolvedRole: 'student',
        error:
          'New accounts register as Students first. Only the Mess Secretary can appoint Mess Managers.',
      };
    }
    return { allowed: true, resolvedRole: 'student' };
  }

  if (requestedRole === 'secretary' && storedRole !== 'secretary') {
    return {
      allowed: false,
      resolvedRole: storedRole,
      error: 'Access denied: Secretary console requires Mess Secretary privileges.',
    };
  }

  if (requestedRole === 'manager') {
    if (storedRole !== 'manager' && storedRole !== 'secretary') {
      return {
        allowed: false,
        resolvedRole: storedRole,
        error:
          'Access denied: Mess Manager portal requires an active monthly rotation appointment.',
      };
    }
    if (storedRole === 'manager') {
      if (managerSlot === null) {
        return {
          allowed: false,
          resolvedRole: 'student',
          error:
            'No active Mess Manager rotation appointment found for this ID. Contact the Mess Secretary.',
        };
      }
      if (managerSlot && (!managerSlot.active || managerSlot.endDate < istDateStr)) {
        return {
          allowed: false,
          resolvedRole: 'student',
          error: `Manager term (${managerSlot.monthLabel}) expired on ${managerSlot.endDate}. Monthly privileges have been revoked.`,
        };
      }
    }
  }

  return {
    allowed: true,
    resolvedRole: requestedRole === 'student' ? 'student' : storedRole,
  };
}

export function validateMealToggleWindow(params: {
  dateStr: string;
  mealType: 'lunch' | 'dinner';
  nextValue: boolean;
  currentValue?: boolean;
  rules?: MessRulesConfig;
  serverOffsetMs?: number;
}): { allowed: boolean; isDuplicate?: boolean; error?: string } {
  const {
    dateStr,
    mealType,
    nextValue,
    currentValue,
    rules = DEFAULT_RULES,
    serverOffsetMs = 0,
  } = params;

  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    return { allowed: false, error: 'Invalid IST meal date format.' };
  }

  const ist = computeClientIstStatus(rules, serverOffsetMs);

  if (mealType === 'lunch') {
    const isLocked =
      dateStr < ist.tomorrowDateStr || (dateStr === ist.tomorrowDateStr && ist.lunchLocked);
    if (isLocked) {
      return {
        allowed: false,
        error: `Lunch (${formatBadgeDate(dateStr)}) is LOCKED. Server cutoff (${ist.lunchCutoffLabel.replace('Closed: ', '').replace('Cutoff: ', '')}) has passed.`,
      };
    }
  } else {
    const isLocked = dateStr < ist.istDateStr || (dateStr === ist.istDateStr && ist.dinnerLocked);
    if (isLocked) {
      return {
        allowed: false,
        error: `Dinner (${formatBadgeDate(dateStr)}) is LOCKED. Server cutoff (${ist.dinnerCutoffLabel.replace('Closed: ', '').replace('Cutoff: ', '')}) has passed.`,
      };
    }
  }

  if (typeof currentValue === 'boolean' && currentValue === nextValue) {
    const label = mealType === 'lunch' ? 'Lunch' : 'Dinner';
    return {
      allowed: false,
      isDuplicate: true,
      error: `${label} (${formatBadgeDate(dateStr)}) is already ${nextValue ? 'ON' : 'OFF'} — duplicate submission prevented.`,
    };
  }

  return { allowed: true };
}

export function validateFineSubmission(params: {
  reporterUid: string;
  reporterPortalId: string;
  targetStudentUid: string;
  targetStudentId: string;
  category: FineCategory;
  reason: string;
  amount: number;
}): { valid: boolean; error?: string } {
  if (!VALID_FINE_CATEGORIES.includes(params.category)) {
    return { valid: false, error: 'Select a valid fine category.' };
  }
  if (!params.targetStudentId.trim()) {
    return { valid: false, error: 'Select a student before submitting a fine.' };
  }
  if (
    params.targetStudentUid === params.reporterUid ||
    params.targetStudentId.toUpperCase() === params.reporterPortalId.toUpperCase()
  ) {
    return {
      valid: false,
      error: 'Managers cannot submit or self-report fines against their own account.',
    };
  }
  const cleanReason = params.reason.trim();
  if (cleanReason.length < 5 || cleanReason.length > 400) {
    return {
      valid: false,
      error: 'Violation details must be between 5 and 400 characters.',
    };
  }
  if (!Number.isFinite(params.amount) || params.amount < 10 || params.amount > 5000) {
    return {
      valid: false,
      error: 'Penalty amount must be between ₹10 and ₹5,000.',
    };
  }
  return { valid: true };
}

export function computeNextFineReviewState(params: {
  decision: 'approved' | 'rejected' | 'waived';
  originalAmount: number;
  paidAmount: number;
  modifiedAmount?: number;
}): {
  amount: number;
  approvalStatus: FineApprovalStatus;
  paymentStatus: FinePaymentStatus;
} {
  const amount =
    typeof params.modifiedAmount === 'number' &&
    params.modifiedAmount >= 10 &&
    params.modifiedAmount <= 5000
      ? params.modifiedAmount
      : params.originalAmount;

  const paymentStatus: FinePaymentStatus =
    params.decision === 'waived' || params.decision === 'rejected'
      ? 'Waived'
      : params.paidAmount >= amount
        ? 'Paid'
        : params.paidAmount > 0
          ? 'Partially Paid'
          : 'Pending';

  return {
    amount,
    approvalStatus: params.decision,
    paymentStatus,
  };
}

export function validateFourManagerCohort(slots: ManagerRotationSlot[]): {
  valid: boolean;
  maleCount: number;
  femaleCount: number;
  error?: string;
} {
  const activeSlots = slots.filter((s) => s.active);
  const maleCount = activeSlots.filter((s) => s.gender === 'male').length;
  const femaleCount = activeSlots.filter((s) => s.gender === 'female').length;

  if (activeSlots.length !== 4 || maleCount !== 2 || femaleCount !== 2) {
    return {
      valid: false,
      maleCount,
      femaleCount,
      error: `Monthly rotation requires exactly 4 active managers (2 male, 2 female). Found ${maleCount} male, ${femaleCount} female.`,
    };
  }
  return { valid: true, maleCount, femaleCount };
}

export function formatUserFacingError(err: unknown, fallback = 'An unexpected error occurred.'): string {
  if (!err) return fallback;
  const raw = err instanceof Error ? err.message : String(err);

  // Parse structured FirestoreErrorInfo JSON without leaking raw uids/paths/tokens
  if (raw.startsWith('{') && raw.includes('"error"')) {
    try {
      const parsed = JSON.parse(raw) as { error?: string; operationType?: string; path?: string };
      if (parsed.error?.toLowerCase().includes('missing or insufficient permissions')) {
        return 'Permission denied by server security rules. Verify your account role or session.';
      }
      if (parsed.error?.toLowerCase().includes('offline')) {
        return 'Unable to reach Firebase database. Check your internet connection and retry.';
      }
      return parsed.error || fallback;
    } catch {
      // Fall through to code matching
    }
  }

  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code: unknown }).code)
      : '';

  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
      return 'Incorrect Portal ID or password. Please check your credentials or reset your password.';
    case 'auth/user-not-found':
      return 'No registered account matches this Portal ID. Contact the Mess Secretary or sign in with Google.';
    case 'auth/too-many-requests':
      return 'Too many failed attempts. Please wait a few minutes before trying again.';
    case 'auth/network-request-failed':
      return 'Network connection lost. Please check internet access and try again.';
    case 'auth/popup-closed-by-user':
      return 'Sign-in popup was closed before completing authentication.';
    case 'auth/operation-not-allowed':
      return 'Email/Password sign-in is not yet enabled in Firebase Console. Enable Email/Password under Authentication or click "Continue with Google (Firebase Auth)".';
    default:
      return raw || fallback;
  }
}
