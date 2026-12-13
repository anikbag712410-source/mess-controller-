import { describe, expect, it } from 'vitest';
import type { ManagerRotationSlot } from '../shared/types.ts';
import {
  computeNextFineReviewState,
  VALID_FINE_CATEGORIES,
  validateFineSubmission,
  validateFourManagerCohort,
} from '../src/lib/messValidation.ts';

function makeSlot(
  slotId: 'ROT-B1' | 'ROT-B2' | 'ROT-G1' | 'ROT-G2',
  gender: 'male' | 'female',
  active = true,
): ManagerRotationSlot {
  return {
    rotationId: `2026-12_${slotId}`,
    slotId,
    monthKey: '2026-12',
    monthLabel: 'Dec 2026',
    gender,
    wing: gender === 'male' ? 'Boys' : 'Girls',
    hostel: gender === 'male' ? 'Hostel 1' : 'Ladies Hostel',
    managerId: `${slotId.replace('ROT', 'MGR')}-DEC26`,
    managerName: 'Test Manager',
    studentRefId: 'BCKV-AG-23018',
    startDate: '2026-12-01',
    endDate: '2026-12-31',
    expiresAtLabel: '31 Dec 2026 • 11:59 PM IST',
    active,
  };
}

describe('Fine Management & 4-Manager Monthly Rotation Rules', () => {
  it('validates all four institutional fine categories and rejects invalid payloads', () => {
    expect(VALID_FINE_CATEGORIES).toHaveLength(4);

    const valid = validateFineSubmission({
      reporterUid: 'mgr_uid_1',
      reporterPortalId: 'MGR-B1-DEC26',
      targetStudentUid: 'stu_uid_1',
      targetStudentId: 'BCKV-AG-23041',
      category: 'Food wastage',
      reason: 'Left full lunch plate untouched during mess serving.',
      amount: 150,
    });
    expect(valid).toEqual({ valid: true });

    expect(
      validateFineSubmission({
        reporterUid: 'mgr_uid_1',
        reporterPortalId: 'MGR-B1-DEC26',
        targetStudentUid: 'mgr_uid_1',
        targetStudentId: 'BCKV-AG-23018',
        category: 'Food wastage',
        reason: 'Self-reported fine attempt',
        amount: 150,
      }).valid,
    ).toBe(false);

    expect(
      validateFineSubmission({
        reporterUid: 'mgr_uid_1',
        reporterPortalId: 'BCKV-AG-23018',
        targetStudentUid: 'stu_uid_2',
        targetStudentId: 'BCKV-AG-23018',
        category: 'Food wastage',
        reason: 'Same portal ID attempt',
        amount: 150,
      }).valid,
    ).toBe(false);

    expect(
      validateFineSubmission({
        reporterUid: 'mgr_uid_1',
        reporterPortalId: 'MGR-B1-DEC26',
        targetStudentUid: 'stu_uid_1',
        targetStudentId: 'BCKV-AG-23041',
        category: 'Food wastage',
        reason: 'Bad',
        amount: 150,
      }).valid,
    ).toBe(false);

    expect(
      validateFineSubmission({
        reporterUid: 'mgr_uid_1',
        reporterPortalId: 'MGR-B1-DEC26',
        targetStudentUid: 'stu_uid_1',
        targetStudentId: 'BCKV-AG-23041',
        category: 'Food wastage',
        reason: 'Valid detailed violation reason',
        amount: 5,
      }).valid,
    ).toBe(false);

    expect(
      validateFineSubmission({
        reporterUid: 'mgr_uid_1',
        reporterPortalId: 'MGR-B1-DEC26',
        targetStudentUid: 'stu_uid_1',
        targetStudentId: 'BCKV-AG-23041',
        category: 'Food wastage',
        reason: 'Valid detailed violation reason',
        amount: 9999,
      }).valid,
    ).toBe(false);
  });

  it('computes Secretary approval, modification, rejection, and waiver states accurately', () => {
    expect(
      computeNextFineReviewState({
        decision: 'approved',
        originalAmount: 150,
        paidAmount: 0,
      }),
    ).toEqual({
      amount: 150,
      approvalStatus: 'approved',
      paymentStatus: 'Pending',
    });

    expect(
      computeNextFineReviewState({
        decision: 'approved',
        originalAmount: 200,
        paidAmount: 100,
        modifiedAmount: 100,
      }),
    ).toEqual({
      amount: 100,
      approvalStatus: 'approved',
      paymentStatus: 'Paid',
    });

    expect(
      computeNextFineReviewState({
        decision: 'approved',
        originalAmount: 200,
        paidAmount: 50,
      }),
    ).toEqual({
      amount: 200,
      approvalStatus: 'approved',
      paymentStatus: 'Partially Paid',
    });

    expect(
      computeNextFineReviewState({
        decision: 'rejected',
        originalAmount: 150,
        paidAmount: 0,
      }).paymentStatus,
    ).toBe('Waived');

    expect(
      computeNextFineReviewState({
        decision: 'waived',
        originalAmount: 150,
        paidAmount: 0,
      }).paymentStatus,
    ).toBe('Waived');
  });

  it('enforces exactly 4 active monthly managers (2 male, 2 female)', () => {
    const validCohort = validateFourManagerCohort([
      makeSlot('ROT-B1', 'male', true),
      makeSlot('ROT-B2', 'male', true),
      makeSlot('ROT-G1', 'female', true),
      makeSlot('ROT-G2', 'female', true),
    ]);
    expect(validCohort).toEqual({ valid: true, maleCount: 2, femaleCount: 2 });

    const missingOne = validateFourManagerCohort([
      makeSlot('ROT-B1', 'male', true),
      makeSlot('ROT-B2', 'male', false),
      makeSlot('ROT-G1', 'female', true),
      makeSlot('ROT-G2', 'female', true),
    ]);
    expect(missingOne.valid).toBe(false);

    const wrongGenderBalance = validateFourManagerCohort([
      makeSlot('ROT-B1', 'male', true),
      makeSlot('ROT-B2', 'male', true),
      makeSlot('ROT-G1', 'male', true),
      makeSlot('ROT-G2', 'female', true),
    ]);
    expect(wrongGenderBalance.valid).toBe(false);
  });
});
