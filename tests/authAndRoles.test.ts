import { describe, expect, it } from 'vitest';
import type { ManagerRotationSlot } from '../shared/types.ts';
import {
  formatUserFacingError,
  normalizePortalId,
  validatePortalId,
  verifyRoleAndAccountStatus,
} from '../src/lib/messValidation.ts';
import { mapPortalIdToAuthEmail } from '../src/services/messFirestore.ts';

function buildSlot(overrides: Partial<ManagerRotationSlot> = {}): ManagerRotationSlot {
  return {
    rotationId: '2026-12_ROT-B1',
    slotId: 'ROT-B1',
    monthKey: '2026-12',
    monthLabel: 'Dec 2026',
    gender: 'male',
    wing: 'Boys',
    hostel: 'Hostel 1',
    managerId: 'MGR-B1-DEC26',
    managerName: 'Arnab Mukherjee',
    studentRefId: 'BCKV-AG-23018',
    startDate: '2026-12-01',
    endDate: '2026-12-31',
    expiresAtLabel: '31 Dec 2026 • 11:59 PM IST',
    active: true,
    ...overrides,
  };
}

describe('Authentication, Portal ID & Role Verification', () => {
  it('normalizes valid student, manager, and secretary IDs and maps auth email', () => {
    expect(normalizePortalId('  bckv-ag-23041 ')).toBe('BCKV-AG-23041');
    expect(validatePortalId('bckv-ag-23041', 'student')).toEqual({
      valid: true,
      normalized: 'BCKV-AG-23041',
    });
    expect(validatePortalId('mgr-b1-dec26', 'manager')).toEqual({
      valid: true,
      normalized: 'MGR-B1-DEC26',
    });
    expect(validatePortalId('sec-bckv-01', 'secretary')).toEqual({
      valid: true,
      normalized: 'SEC-BCKV-01',
    });
    expect(mapPortalIdToAuthEmail('BCKV-AG-23041')).toBe('bckv-ag-23041@mess.bckv.edu.in');
    expect(mapPortalIdToAuthEmail('anikbag712410@gmail.com')).toBe('anikbag712410@gmail.com');
  });

  it('rejects empty, malformed, and cross-role Portal IDs', () => {
    expect(validatePortalId('   ', 'student').valid).toBe(false);
    expect(validatePortalId('AB', 'student').valid).toBe(false);
    expect(validatePortalId('BCKV@BAD!ID', 'student').valid).toBe(false);
    expect(validatePortalId('MGR-B1-DEC26', 'student').valid).toBe(false);
    expect(validatePortalId('SEC-BCKV-01', 'student').valid).toBe(false);
    expect(validatePortalId('BCKV-AG-23041', 'manager').valid).toBe(false);
    expect(validatePortalId('BCKV-AG-23041', 'secretary').valid).toBe(false);
    expect(validatePortalId('MGR-B1-DEC26', 'secretary').valid).toBe(false);
  });

  it('blocks new non-bootstrap users from self-registering as manager or secretary', () => {
    expect(
      verifyRoleAndAccountStatus({
        isBootstrapAdmin: false,
        requestedRole: 'student',
        istDateStr: '2026-12-13',
      }),
    ).toEqual({ allowed: true, resolvedRole: 'student' });

    const mgrAttempt = verifyRoleAndAccountStatus({
      isBootstrapAdmin: false,
      requestedRole: 'manager',
      istDateStr: '2026-12-13',
    });
    expect(mgrAttempt.allowed).toBe(false);

    const secAttempt = verifyRoleAndAccountStatus({
      isBootstrapAdmin: false,
      requestedRole: 'secretary',
      istDateStr: '2026-12-13',
    });
    expect(secAttempt.allowed).toBe(false);
  });

  it('prevents privilege escalation for existing student accounts and enforces deactivation', () => {
    const escalatedManager = verifyRoleAndAccountStatus({
      isBootstrapAdmin: false,
      requestedRole: 'manager',
      storedRole: 'student',
      accountActive: true,
      istDateStr: '2026-12-13',
    });
    expect(escalatedManager.allowed).toBe(false);

    const escalatedSecretary = verifyRoleAndAccountStatus({
      isBootstrapAdmin: false,
      requestedRole: 'secretary',
      storedRole: 'manager',
      accountActive: true,
      istDateStr: '2026-12-13',
    });
    expect(escalatedSecretary.allowed).toBe(false);

    const deactivatedUser = verifyRoleAndAccountStatus({
      isBootstrapAdmin: false,
      requestedRole: 'student',
      storedRole: 'student',
      accountActive: false,
      istDateStr: '2026-12-13',
    });
    expect(deactivatedUser.allowed).toBe(false);
    expect(deactivatedUser.error).toContain('deactivated');
  });

  it('allows active non-expired managers and revokes inactive, missing, or expired terms', () => {
    const validManager = verifyRoleAndAccountStatus({
      isBootstrapAdmin: false,
      requestedRole: 'manager',
      storedRole: 'manager',
      accountActive: true,
      managerSlot: buildSlot({ active: true, endDate: '2026-12-31' }),
      istDateStr: '2026-12-13',
    });
    expect(validManager).toEqual({ allowed: true, resolvedRole: 'manager' });

    const expiredManager = verifyRoleAndAccountStatus({
      isBootstrapAdmin: false,
      requestedRole: 'manager',
      storedRole: 'manager',
      accountActive: true,
      managerSlot: buildSlot({ active: true, endDate: '2026-12-31' }),
      istDateStr: '2027-01-01',
    });
    expect(expiredManager.allowed).toBe(false);
    expect(expiredManager.resolvedRole).toBe('student');

    const deactivatedSlot = verifyRoleAndAccountStatus({
      isBootstrapAdmin: false,
      requestedRole: 'manager',
      storedRole: 'manager',
      accountActive: true,
      managerSlot: buildSlot({ active: false, endDate: '2026-12-31' }),
      istDateStr: '2026-12-13',
    });
    expect(deactivatedSlot.allowed).toBe(false);

    const missingSlot = verifyRoleAndAccountStatus({
      isBootstrapAdmin: false,
      requestedRole: 'manager',
      storedRole: 'manager',
      accountActive: true,
      managerSlot: null,
      istDateStr: '2026-12-13',
    });
    expect(missingSlot.allowed).toBe(false);
  });

  it('permits bootstrap admin to inspect student, manager, and secretary portals', () => {
    for (const requestedRole of ['student', 'manager', 'secretary'] as const) {
      const res = verifyRoleAndAccountStatus({
        isBootstrapAdmin: true,
        requestedRole,
        storedRole: 'secretary',
        accountActive: true,
        istDateStr: '2026-12-13',
      });
      expect(res).toEqual({ allowed: true, resolvedRole: requestedRole });
    }
  });

  it('sanitizes Firestore JSON and Firebase Auth errors into safe user-facing messages', () => {
    const rawJsonError = new Error(
      JSON.stringify({
        error: 'Missing or insufficient permissions.',
        operationType: 'write',
        path: 'fine_records/SECRET_UID_123',
        authInfo: { userId: 'SECRET_UID_123', email: 'secret@example.com' },
      }),
    );
    const formattedPerm = formatUserFacingError(rawJsonError);
    expect(formattedPerm).toContain('Permission denied');
    expect(formattedPerm).not.toContain('SECRET_UID_123');
    expect(formattedPerm).not.toContain('secret@example.com');

    expect(formatUserFacingError({ code: 'auth/invalid-credential' })).toContain('Incorrect Portal ID');
    expect(formatUserFacingError({ code: 'auth/user-not-found' })).toContain('No registered account');
    expect(formatUserFacingError({ code: 'auth/too-many-requests' })).toContain('Too many failed');
    expect(formatUserFacingError({ code: 'auth/network-request-failed' })).toContain('Network');
    expect(formatUserFacingError({ code: 'auth/operation-not-allowed' })).toContain('Email/Password');
    expect(formatUserFacingError({ code: 'auth/popup-closed-by-user' })).toContain('popup was closed');
  });
});
