import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { doc, getDoc, serverTimestamp, setDoc, Timestamp, updateDoc } from 'firebase/firestore';

// Note: Run via `npm run test:emulator` inside an environment with Java + Firestore Emulator installed.
let testEnv: RulesTestEnvironment;

function futureIstDateStr(): string {
  const istNow = new Date(Date.now() + 330 * 60 * 1000 + 3 * 24 * 60 * 60 * 1000);
  const y = istNow.getUTCFullYear();
  const m = String(istNow.getUTCMonth() + 1).padStart(2, '0');
  const d = String(istNow.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function dateInt(dateStr: string): number {
  return Number(dateStr.replace(/-/g, ''));
}

describe('Firestore Security Rules Integration (Emulator)', () => {
  beforeAll(async () => {
    const rules = fs.readFileSync(path.join(process.cwd(), 'firestore.rules'), 'utf8');
    testEnv = await initializeTestEnvironment({
      projectId: 'bckv-smart-mess-test',
      firestore: { rules, host: '127.0.0.1', port: 8080 },
    });
  });

  beforeEach(async () => {
    await testEnv.clearFirestore();
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(doc(db, 'users', 'student_1'), {
        uid: 'student_1',
        portalId: 'BCKV-AG-23041',
        name: 'Anirban Sen',
        role: 'student',
        hostel: 'Hostel 2',
        active: true,
        createdAt: Timestamp.now(),
        updatedAt: Timestamp.now(),
      });
      await setDoc(doc(db, 'users', 'manager_1'), {
        uid: 'manager_1',
        portalId: 'MGR-B1-DEC26',
        name: 'Arnab Mukherjee',
        role: 'manager',
        hostel: 'Hostel 1',
        active: true,
        createdAt: Timestamp.now(),
        updatedAt: Timestamp.now(),
      });
      await setDoc(doc(db, 'users', 'secretary_1'), {
        uid: 'secretary_1',
        portalId: 'SEC-BCKV-01',
        name: 'Prof. Subrata Chakraborty',
        role: 'secretary',
        hostel: 'Mess Secretary Office',
        active: true,
        createdAt: Timestamp.now(),
        updatedAt: Timestamp.now(),
      });
    });
  });

  afterAll(async () => {
    if (testEnv) await testEnv.cleanup();
  });

  it('blocks unauthenticated reads and unverified emails', async () => {
    const anonDb = testEnv.unauthenticatedContext().firestore();
    await assertFails(getDoc(doc(anonDb, 'system_settings', 'mess_config')));

    const unverifiedDb = testEnv
      .authenticatedContext('student_1', { email: 'stu@mess.bckv.edu.in', email_verified: false })
      .firestore();
    await assertFails(getDoc(doc(unverifiedDb, 'users', 'student_1')));
  });

  it('blocks student role escalation and cross-student meal tampering', async () => {
    const stuDb = testEnv
      .authenticatedContext('student_1', { email: 'stu1@mess.bckv.edu.in', email_verified: true })
      .firestore();

    await assertFails(updateDoc(doc(stuDb, 'users', 'student_1'), { role: 'secretary', updatedAt: serverTimestamp() }));
    await assertFails(
      setDoc(doc(stuDb, 'meal_records', `student_2_${futureIstDateStr()}`), {
        id: `student_2_${futureIstDateStr()}`,
        studentUid: 'student_2',
        studentId: 'BCKV-AG-23018',
        studentName: 'Other Student',
        hostel: 'Hostel 1',
        date: futureIstDateStr(),
        dateInt: dateInt(futureIstDateStr()),
        lunch: false,
        dinner: true,
        secretaryOverride: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }),
    );

    await assertSucceeds(
      setDoc(doc(stuDb, 'meal_records', `student_1_${futureIstDateStr()}`), {
        id: `student_1_${futureIstDateStr()}`,
        studentUid: 'student_1',
        studentId: 'BCKV-AG-23041',
        studentName: 'Anirban Sen',
        hostel: 'Hostel 2',
        date: futureIstDateStr(),
        dateInt: dateInt(futureIstDateStr()),
        lunch: false,
        dinner: true,
        secretaryOverride: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }),
    );
  });

  it('enforces fine workflow: manager creates pending fine (never self), Secretary approves', async () => {
    const mgrDb = testEnv
      .authenticatedContext('manager_1', { email: 'mgr@mess.bckv.edu.in', email_verified: true })
      .firestore();
    const secDb = testEnv
      .authenticatedContext('secretary_1', { email: 'anikbag712410@gmail.com', email_verified: true })
      .firestore();

    // Manager self-fine denied
    await assertFails(
      setDoc(doc(mgrDb, 'fine_records', 'FINE-SELF'), {
        id: 'FINE-SELF',
        studentUid: 'manager_1',
        studentId: 'BCKV-AG-23018',
        studentName: 'Self Target',
        hostel: 'Hostel 1',
        category: 'Food wastage',
        reason: 'Self fine test',
        amount: 100,
        paidAmount: 0,
        dateLabel: '13 Dec 2026',
        managerId: 'MGR-B1-DEC26',
        reportedByUid: 'manager_1',
        reportedByName: 'Arnab Mukherjee',
        approvalStatus: 'pending_approval',
        paymentStatus: 'Pending',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }),
    );

    // Manager creating fine directly as approved denied
    await assertFails(
      setDoc(doc(mgrDb, 'fine_records', 'FINE-AUTO-APPROVE'), {
        id: 'FINE-AUTO-APPROVE',
        studentUid: 'student_1',
        studentId: 'BCKV-AG-23041',
        studentName: 'Anirban Sen',
        hostel: 'Hostel 2',
        category: 'Food wastage',
        reason: 'Valid reason for food wastage fine',
        amount: 150,
        paidAmount: 0,
        dateLabel: '13 Dec 2026',
        managerId: 'MGR-B1-DEC26',
        reportedByUid: 'manager_1',
        reportedByName: 'Arnab Mukherjee',
        approvalStatus: 'approved',
        paymentStatus: 'Pending',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }),
    );

    // Valid manager pending fine allowed, then Secretary approval allowed
    await assertSucceeds(
      setDoc(doc(mgrDb, 'fine_records', 'FINE-VALID-1'), {
        id: 'FINE-VALID-1',
        studentUid: 'student_1',
        studentId: 'BCKV-AG-23041',
        studentName: 'Anirban Sen',
        hostel: 'Hostel 2',
        category: 'Food wastage',
        reason: 'Valid reason for food wastage fine',
        amount: 150,
        paidAmount: 0,
        dateLabel: '13 Dec 2026',
        managerId: 'MGR-B1-DEC26',
        reportedByUid: 'manager_1',
        reportedByName: 'Arnab Mukherjee',
        approvalStatus: 'pending_approval',
        paymentStatus: 'Pending',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }),
    );

    await assertFails(
      updateDoc(doc(mgrDb, 'fine_records', 'FINE-VALID-1'), {
        approvalStatus: 'approved',
        updatedAt: serverTimestamp(),
      }),
    );

    await assertSucceeds(
      updateDoc(doc(secDb, 'fine_records', 'FINE-VALID-1'), {
        approvalStatus: 'approved',
        reviewedBy: 'Approved by Secretary',
        updatedAt: serverTimestamp(),
      }),
    );
  });
});
