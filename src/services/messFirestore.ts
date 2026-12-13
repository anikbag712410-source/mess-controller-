import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import type {
  Announcement,
  AuditLogEntry,
  DailyMenu,
  FineApprovalStatus,
  FineCategory,
  FinePayment,
  FinePaymentStatus,
  FineRecord,
  HostelName,
  ManagerRotationSlot,
  MessRulesConfig,
  MessUser,
  StudentMealToggle,
  UserRole,
} from '../../shared/types.ts';
import { db, handleFirestoreError, OperationType } from '../lib/firebase.ts';
import {
  addDaysIst,
  computeClientIstStatus,
  dateStrToInt,
  DEFAULT_RULES,
  formatBadgeDate,
  formatDisplayDate,
} from '../lib/istClock.ts';
import {
  computeNextFineReviewState,
  validateFineSubmission,
  validateFourManagerCohort,
  validateMealToggleWindow,
  verifyRoleAndAccountStatus,
} from '../lib/messValidation.ts';

export const BOOTSTRAP_ADMIN_EMAIL = 'anikbag712410@gmail.com';

export interface NotificationItem {
  id: string;
  recipientUid: string;
  title: string;
  body: string;
  category: 'meal' | 'fine' | 'rotation' | 'announcement';
  read: boolean;
  createdAt: string;
}

export interface StudentRecordItem {
  studentId: string;
  uid?: string;
  name: string;
  hostel: HostelName;
  room: string;
  department: string;
  gender: 'male' | 'female';
  paidDuesTotal: number;
  active: boolean;
}

export interface FirestoreUserProfile extends MessUser {
  uid: string;
  portalId: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface FirestoreMealRecord extends StudentMealToggle {
  id: string;
  studentUid: string;
  studentId: string;
  studentName: string;
  hostel: HostelName;
  dateInt: number;
  secretaryOverride: boolean;
}

export interface FirestoreFineRecord extends FineRecord {
  studentUid: string;
  reportedByUid: string;
  reportedByName: string;
}

export const PORTAL_DIRECTORY: Record<
  string,
  {
    portalId: string;
    name: string;
    role: UserRole;
    hostel: HostelName | 'Mess Secretary Office';
    room?: string;
    department?: string;
    gender?: 'male' | 'female';
    wing?: 'Boys' | 'Girls';
    expiresAtLabel?: string;
  }
> = {
  'BCKV-AG-23041': {
    portalId: 'BCKV-AG-23041',
    name: 'Anirban Sen',
    role: 'student',
    hostel: 'Hostel 2',
    room: 'Room 204',
    department: 'B.Sc. Agriculture (3rd Yr)',
    gender: 'male',
  },
  'BCKV-AG-23018': {
    portalId: 'BCKV-AG-23018',
    name: 'Subhajit Mondal',
    role: 'student',
    hostel: 'Hostel 1',
    room: 'Room 112',
    department: 'B.Sc. Agriculture (3rd Yr)',
    gender: 'male',
  },
  'BCKV-HT-23007': {
    portalId: 'BCKV-HT-23007',
    name: 'Rituparna Das',
    role: 'student',
    hostel: 'Ladies Hostel',
    room: 'Room 308',
    department: 'B.Sc. Horticulture (3rd Yr)',
    gender: 'female',
  },
  'BCKV-AG-23055': {
    portalId: 'BCKV-AG-23055',
    name: 'Soumyadip Ghosh',
    role: 'student',
    hostel: 'Hostel 2',
    room: 'Room 219',
    department: 'B.Sc. Agriculture (2nd Yr)',
    gender: 'male',
  },
  'BCKV-HT-23022': {
    portalId: 'BCKV-HT-23022',
    name: 'Poulomi Chatterjee',
    role: 'student',
    hostel: 'Ladies Hostel',
    room: 'Room 105',
    department: 'B.Sc. Horticulture (2nd Yr)',
    gender: 'female',
  },
  'BCKV-AG-24011': {
    portalId: 'BCKV-AG-24011',
    name: 'Debanjan Roy',
    role: 'student',
    hostel: 'Hostel 1',
    room: 'Room 104',
    department: 'B.Sc. Agriculture (1st Yr)',
    gender: 'male',
  },
  'MGR-B1-DEC26': {
    portalId: 'MGR-B1-DEC26',
    name: 'Arnab Mukherjee',
    role: 'manager',
    hostel: 'Hostel 1',
    wing: 'Boys',
    gender: 'male',
    expiresAtLabel: '31 Dec 2026 • 11:59 PM IST',
  },
  'MGR-B2-DEC26': {
    portalId: 'MGR-B2-DEC26',
    name: 'Koushik Pal',
    role: 'manager',
    hostel: 'Hostel 2',
    wing: 'Boys',
    gender: 'male',
    expiresAtLabel: '31 Dec 2026 • 11:59 PM IST',
  },
  'MGR-G1-DEC26': {
    portalId: 'MGR-G1-DEC26',
    name: 'Sreemoyee Roy',
    role: 'manager',
    hostel: 'Ladies Hostel',
    wing: 'Girls',
    gender: 'female',
    expiresAtLabel: '31 Dec 2026 • 11:59 PM IST',
  },
  'MGR-G2-DEC26': {
    portalId: 'MGR-G2-DEC26',
    name: 'Ananya Biswas',
    role: 'manager',
    hostel: 'Ladies Hostel',
    wing: 'Girls',
    gender: 'female',
    expiresAtLabel: '31 Dec 2026 • 11:59 PM IST',
  },
  'SEC-BCKV-01': {
    portalId: 'SEC-BCKV-01',
    name: 'Prof. Subrata Chakraborty',
    role: 'secretary',
    hostel: 'Mess Secretary Office',
    department: 'Mess Secretary, BCKV Burdwan',
  },
};

export function mapPortalIdToAuthEmail(portalId: string): string {
  const clean = portalId.trim().toLowerCase();
  if (clean.includes('@')) return clean;
  return `${clean}@mess.bckv.edu.in`;
}

function tsToIso(val: unknown): string {
  if (val instanceof Timestamp) return val.toDate().toISOString();
  if (typeof val === 'string') return val;
  return new Date().toISOString();
}

async function safeGetDoc(ref: ReturnType<typeof doc>, pathLabel: string) {
  try {
    return await getDoc(ref);
  } catch (err) {
    console.warn(`Optional read failed for ${pathLabel}:`, err instanceof Error ? err.message : String(err));
    return null;
  }
}

async function writeAuditLog(params: {
  action: string;
  targetCollection: string;
  targetId: string;
  actorUid: string;
  actorName: string;
  actorRole: UserRole;
  details: string;
}) {
  const id = `LOG_${Date.now()}_${Math.floor(100 + Math.random() * 899)}`;
  try {
    await setDoc(doc(db, 'audit_logs', id), {
      id,
      action: params.action.slice(0, 80),
      targetCollection: params.targetCollection.slice(0, 64),
      targetId: params.targetId.slice(0, 160),
      actorUid: params.actorUid,
      actorName: params.actorName.slice(0, 80),
      actorRole: params.actorRole,
      details: params.details.slice(0, 400),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    console.warn('Audit log write skipped:', err instanceof Error ? err.message : String(err));
  }
}

export async function initializeUserAndSeedIfNeeded(
  firebaseUser: User,
  requestedRole: UserRole,
  requestedPortalId: string,
  serverOffsetMs: number,
): Promise<FirestoreUserProfile> {
  const uid = firebaseUser.uid;
  const email = (firebaseUser.email || '').toLowerCase();
  const isBootstrapAdmin = email === BOOTSTRAP_ADMIN_EMAIL;
  const cleanPortalId = requestedPortalId.trim().toUpperCase();
  const directoryEntry = PORTAL_DIRECTORY[cleanPortalId];

  const userRef = doc(db, 'users', uid);
  let existingUser: Record<string, unknown> | null = null;
  try {
    const snap = await getDoc(userRef);
    if (snap.exists()) {
      existingUser = snap.data();
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `users/${uid}`);
  }

  const istNow = computeClientIstStatus(DEFAULT_RULES, serverOffsetMs);
  let managerSlot: ManagerRotationSlot | null = null;
  if (requestedRole === 'manager' && cleanPortalId) {
    try {
      const mgrSnap = await getDoc(doc(db, 'managers', cleanPortalId));
      if (mgrSnap.exists()) {
        const mData = mgrSnap.data();
        const mMonth = String(mData.monthKey || '');
        managerSlot = {
          rotationId: `${mMonth}_${cleanPortalId}`,
          slotId: 'ROT-B1',
          monthKey: mMonth,
          monthLabel: mMonth,
          gender: mData.gender === 'female' ? 'female' : 'male',
          wing: mData.gender === 'female' ? 'Girls' : 'Boys',
          hostel: (mData.hostel || 'Hostel 1') as HostelName,
          managerId: cleanPortalId,
          managerName: String(mData.name || ''),
          studentRefId: String(mData.studentRefId || ''),
          startDate: `${mMonth}-01`,
          endDate: `${mMonth}-31`,
          expiresAtLabel: String(mData.expiresAtLabel || ''),
          active: Boolean(mData.active),
        };
      }
    } catch (err) {
      console.warn('Unable to inspect manager appointment status:', err instanceof Error ? err.message : String(err));
    }
  }

  let accountActive =
    existingUser && typeof existingUser.active === 'boolean' ? existingUser.active : true;
  if (requestedRole === 'student' && cleanPortalId && !isBootstrapAdmin) {
    const stuSnap = await safeGetDoc(doc(db, 'students', cleanPortalId), `students/${cleanPortalId}`);
    if (stuSnap?.exists() && stuSnap.data().active === false) {
      accountActive = false;
    }
  }

  const roleCheck = verifyRoleAndAccountStatus({
    isBootstrapAdmin,
    requestedRole,
    storedRole: existingUser && typeof existingUser.role === 'string' ? (existingUser.role as UserRole) : undefined,
    accountActive,
    managerSlot,
    istDateStr: istNow.istDateStr,
  });
  if (!roleCheck.allowed) {
    throw new Error(roleCheck.error || 'Access denied for requested role.');
  }
  const assignedRole: UserRole = roleCheck.resolvedRole;

  const resolvedName =
    directoryEntry && directoryEntry.role === assignedRole
      ? directoryEntry.name
      : firebaseUser.displayName || existingUser?.name?.toString() || 'BCKV Student';

  const resolvedHostel: HostelName | 'Mess Secretary Office' =
    directoryEntry && directoryEntry.role === assignedRole
      ? directoryEntry.hostel
      : assignedRole === 'secretary'
        ? 'Mess Secretary Office'
        : 'Hostel 2';

  const resolvedPortalId =
    cleanPortalId ||
    (assignedRole === 'secretary'
      ? 'SEC-BCKV-01'
      : assignedRole === 'manager'
        ? 'MGR-B1-DEC26'
        : 'BCKV-AG-23041');

  const profilePayload: Record<string, unknown> = {
    uid,
    portalId: resolvedPortalId,
    name: resolvedName,
    role: assignedRole,
    hostel: resolvedHostel,
    active: true,
    updatedAt: serverTimestamp(),
  };

  if (directoryEntry?.room || assignedRole === 'student') {
    profilePayload.room = directoryEntry?.room || 'Room 204';
  }
  if (directoryEntry?.department) {
    profilePayload.department = directoryEntry.department;
  } else if (assignedRole === 'student') {
    profilePayload.department = 'B.Sc. Agriculture';
  }
  if (directoryEntry?.wing) {
    profilePayload.wing = directoryEntry.wing;
  } else if (assignedRole === 'manager') {
    profilePayload.wing = resolvedHostel === 'Ladies Hostel' ? 'Girls' : 'Boys';
  }

  try {
    if (!existingUser) {
      await setDoc(userRef, {
        ...profilePayload,
        createdAt: serverTimestamp(),
      });
    } else if (isBootstrapAdmin) {
      await updateDoc(userRef, profilePayload);
    } else {
      await updateDoc(userRef, {
        name: resolvedName,
        portalId: resolvedPortalId,
        hostel: resolvedHostel,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${uid}`);
  }

  // Isolate PII in private subcollection
  try {
    await setDoc(
      doc(db, 'users', uid, 'private', 'info'),
      {
        uid,
        email: firebaseUser.email || mapPortalIdToAuthEmail(resolvedPortalId),
        updatedAt: serverTimestamp(),
      },
      { merge: true },
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${uid}/private/info`);
  }

  if (isBootstrapAdmin || assignedRole === 'secretary') {
    await seedInstitutionalCollectionsOnce(uid, serverOffsetMs);
  }

  await ensureStudentStarterData(
    uid,
    resolvedPortalId,
    resolvedName,
    resolvedHostel,
    serverOffsetMs,
    isBootstrapAdmin,
  );

  return {
    id: resolvedPortalId,
    uid,
    portalId: resolvedPortalId,
    name: resolvedName,
    role: assignedRole,
    hostel: resolvedHostel,
    room: profilePayload.room as string | undefined,
    department: profilePayload.department as string | undefined,
    wing: profilePayload.wing as 'Boys' | 'Girls' | undefined,
    expiresAtLabel: directoryEntry?.expiresAtLabel,
    active: true,
  };
}

let seedInFlightPromise: Promise<void> | null = null;

async function seedInstitutionalCollectionsOnce(adminUid: string, serverOffsetMs: number) {
  if (seedInFlightPromise) {
    return seedInFlightPromise;
  }
  seedInFlightPromise = runInstitutionalSeed(adminUid, serverOffsetMs).finally(() => {
    seedInFlightPromise = null;
  });
  return seedInFlightPromise;
}

async function runInstitutionalSeed(adminUid: string, serverOffsetMs: number) {
  const settingsRef = doc(db, 'system_settings', 'mess_config');
  let settingsExist = false;
  try {
    const snap = await getDoc(settingsRef);
    settingsExist = snap.exists();
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, 'system_settings/mess_config');
  }
  if (settingsExist) return;

  const ist = computeClientIstStatus(DEFAULT_RULES, serverOffsetMs);
  const today = ist.istDateStr;
  const tomorrow = ist.tomorrowDateStr;
  const monthKey = today.slice(0, 7);

  const batch = writeBatch(db);

  // 1. system_settings
  batch.set(settingsRef, {
    ...DEFAULT_RULES,
    updatedAt: serverTimestamp(),
  });

  // 2. secretary
  batch.set(doc(db, 'secretary', 'SEC-BCKV-01'), {
    secretaryId: 'SEC-BCKV-01',
    uid: adminUid,
    name: 'Prof. Subrata Chakraborty',
    office: 'BCKV Burdwan Hostel Mess Office',
    active: true,
    updatedAt: serverTimestamp(),
  });

  // 3. students
  const studentEntries = Object.values(PORTAL_DIRECTORY).filter((u) => u.role === 'student');
  for (const s of studentEntries) {
    batch.set(doc(db, 'students', s.portalId), {
      studentId: s.portalId,
      uid: s.portalId === 'BCKV-AG-23041' ? adminUid : `roster_${s.portalId}`,
      name: s.name,
      hostel: s.hostel as HostelName,
      room: s.room || 'Room 101',
      department: s.department || 'B.Sc. Agriculture',
      gender: s.gender || 'male',
      paidDuesTotal: DEFAULT_RULES.monthlyMessBaseFee,
      active: true,
      updatedAt: serverTimestamp(),
    });
  }

  // 4. managers + 5. manager_rotation (2 male, 2 female)
  const rotationSeeds: Array<{
    slotId: 'ROT-B1' | 'ROT-B2' | 'ROT-G1' | 'ROT-G2';
    gender: 'male' | 'female';
    wing: 'Boys' | 'Girls';
    hostel: HostelName;
    managerId: string;
    managerName: string;
    studentRefId: string;
  }> = [
    {
      slotId: 'ROT-B1',
      gender: 'male',
      wing: 'Boys',
      hostel: 'Hostel 1',
      managerId: 'MGR-B1-DEC26',
      managerName: 'Arnab Mukherjee',
      studentRefId: 'BCKV-AG-23018',
    },
    {
      slotId: 'ROT-B2',
      gender: 'male',
      wing: 'Boys',
      hostel: 'Hostel 2',
      managerId: 'MGR-B2-DEC26',
      managerName: 'Koushik Pal',
      studentRefId: 'BCKV-AG-23055',
    },
    {
      slotId: 'ROT-G1',
      gender: 'female',
      wing: 'Girls',
      hostel: 'Ladies Hostel',
      managerId: 'MGR-G1-DEC26',
      managerName: 'Sreemoyee Roy',
      studentRefId: 'BCKV-HT-23007',
    },
    {
      slotId: 'ROT-G2',
      gender: 'female',
      wing: 'Girls',
      hostel: 'Ladies Hostel',
      managerId: 'MGR-G2-DEC26',
      managerName: 'Ananya Biswas',
      studentRefId: 'BCKV-HT-23022',
    },
  ];

  for (const r of rotationSeeds) {
    const rotationId = `${monthKey}_${r.slotId}`;
    batch.set(doc(db, 'managers', r.managerId), {
      managerId: r.managerId,
      uid: r.slotId === 'ROT-B1' ? adminUid : `roster_${r.managerId}`,
      studentRefId: r.studentRefId,
      name: r.managerName,
      gender: r.gender,
      hostel: r.hostel,
      monthKey,
      active: true,
      expiresAtLabel: '31 Dec 2026 • 11:59 PM IST',
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'manager_rotation', rotationId), {
      rotationId,
      slotId: r.slotId,
      monthKey,
      monthLabel: 'Dec 2026',
      gender: r.gender,
      wing: r.wing,
      hostel: r.hostel,
      managerId: r.managerId,
      managerName: r.managerName,
      studentRefId: r.studentRefId,
      startDate: `${monthKey}-01`,
      endDate: `${monthKey}-31`,
      expiresAtLabel: '31 Dec 2026 • 11:59 PM IST',
      active: true,
      updatedAt: serverTimestamp(),
    });
  }

  // 6. announcements
  const annSeeds = [
    {
      id: 'ANN-DEC-02',
      title: 'Sunday Special Dinner Menu',
      dateLabel: 'Today',
      body: 'Dinner serving starts at 08:15 PM IST. Please avoid food wastage to prevent manager fine reports.',
      authorName: 'Mess Secretary Office',
      authorUid: adminUid,
      priority: 'urgent',
    },
    {
      id: 'ANN-DEC-01',
      title: 'December Mess Managers Active',
      dateLabel: '01 Dec',
      body: 'Appointed by Mess Secretary: 2 Boys (Hostel 1 & 2) and 2 Girls (Ladies Hostel) managers are active through 31 Dec 2026.',
      authorName: 'Prof. Subrata Chakraborty',
      authorUid: adminUid,
      priority: 'normal',
    },
  ];
  for (const a of annSeeds) {
    const annRef = doc(db, 'announcements', a.id);
    const existingAnn = await safeGetDoc(annRef, `announcements/${a.id}`);
    if (!existingAnn || !existingAnn.exists()) {
      batch.set(annRef, {
        ...a,
        createdAt: serverTimestamp(),
      });
    }
  }

  // 7. menus
  const menuSeeds = [
    {
      date: today,
      lunchMenu: 'Rice, Moong Dal, Beguni, Rohu Fish Curry',
      dinnerMenu: 'Roti, Tadka Dal, Mixed Veg, Sweet',
    },
    {
      date: tomorrow,
      lunchMenu: 'Rice, Dal, Aloo Posto, Egg Curry',
      dinnerMenu: 'Roti, Chana Masala, Jeera Rice, Papad',
    },
    {
      date: addDaysIst(tomorrow, 1),
      lunchMenu: 'Rice, Masoor Dal, Shukto, Paneer Butter Masala',
      dinnerMenu: 'Roti, Dal Makhani, Aloo Gobhi, Salad',
    },
    {
      date: addDaysIst(tomorrow, 2),
      lunchMenu: 'Rice, Dal, Potol Bhaja, Katla Kalia',
      dinnerMenu: 'Khichuri, Labra, Omelette / Beguni, Chutney',
    },
  ];
  for (const m of menuSeeds) {
    batch.set(doc(db, 'menus', m.date), {
      ...m,
      updatedBy: 'Mess Manager Desk',
      updatedAt: serverTimestamp(),
    });
  }

  // 8. fine_records
  const fineSeeds = [
    {
      id: 'FINE-2026-104',
      studentUid: adminUid,
      studentId: 'BCKV-AG-23041',
      studentName: 'Anirban Sen',
      hostel: 'Hostel 2',
      category: 'Food wastage' as FineCategory,
      reason: 'Left full lunch plate untouched after serving during hostel inspection.',
      amount: 150,
      paidAmount: 0,
      dateLabel: '09 Dec 2026',
      managerId: 'MGR-B2-DEC26',
      reportedByUid: adminUid,
      reportedByName: 'Koushik Pal (MGR-B2-DEC26)',
      approvalStatus: 'approved' as FineApprovalStatus,
      paymentStatus: 'Pending' as FinePaymentStatus,
      reviewedBy: 'Approved by Secretary',
    },
    {
      id: 'FINE-2026-109',
      studentUid: 'roster_BCKV-AG-23055',
      studentId: 'BCKV-AG-23055',
      studentName: 'Soumyadip Ghosh',
      hostel: 'Hostel 2',
      category: 'Food wastage' as FineCategory,
      reason: 'Excess rice and curry discarded at dinner bin without prior meal OFF.',
      amount: 150,
      paidAmount: 0,
      dateLabel: '12 Dec 2026',
      managerId: 'MGR-B2-DEC26',
      reportedByUid: adminUid,
      reportedByName: 'Koushik Pal (MGR-B2-DEC26)',
      approvalStatus: 'pending_approval' as FineApprovalStatus,
      paymentStatus: 'Pending' as FinePaymentStatus,
    },
    {
      id: 'FINE-2026-111',
      studentUid: 'roster_BCKV-HT-23007',
      studentId: 'BCKV-HT-23007',
      studentName: 'Rituparna Das',
      hostel: 'Ladies Hostel',
      category: 'Mess rule violations' as FineCategory,
      reason: 'Dining hall utensils taken to room overnight contrary to mess rules.',
      amount: 100,
      paidAmount: 0,
      dateLabel: '13 Dec 2026',
      managerId: 'MGR-G1-DEC26',
      reportedByUid: adminUid,
      reportedByName: 'Sreemoyee Roy (MGR-G1-DEC26)',
      approvalStatus: 'pending_approval' as FineApprovalStatus,
      paymentStatus: 'Pending' as FinePaymentStatus,
    },
  ];
  for (const f of fineSeeds) {
    const fineRef = doc(db, 'fine_records', f.id);
    const existingFine = await safeGetDoc(fineRef, `fine_records/${f.id}`);
    if (!existingFine || !existingFine.exists()) {
      batch.set(fineRef, {
        ...f,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      const prev = existingFine.data();
      if (!prev.approvalStatus && prev.createdAt && prev.studentUid && prev.reportedByUid) {
        batch.set(fineRef, {
          ...f,
          studentUid: String(prev.studentUid),
          reportedByUid: String(prev.reportedByUid),
          createdAt: prev.createdAt,
          updatedAt: serverTimestamp(),
        });
      }
    }
  }

  // 9. audit_logs initial entry (unique ID so it never triggers an update on immutable audit_logs)
  const initLogId = `LOG_INIT_${Date.now()}`;
  batch.set(doc(db, 'audit_logs', initLogId), {
    id: initLogId,
    action: 'SYSTEM_INITIALIZED',
    targetCollection: 'system_settings',
    targetId: 'mess_config',
    actorUid: adminUid,
    actorName: 'Prof. Subrata Chakraborty',
    actorRole: 'secretary',
    details: 'Initialized BCKV Smart Mess IST cutoffs, 4-manager Dec 2026 rotation, and roster.',
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'initial_seed_batch');
  }
}

async function ensureStudentStarterData(
  uid: string,
  studentId: string,
  name: string,
  hostel: HostelName | 'Mess Secretary Office',
  serverOffsetMs: number,
  isBootstrapAdmin: boolean,
) {
  const effectiveHostel: HostelName = hostel === 'Mess Secretary Office' ? 'Hostel 2' : hostel;
  const ist = computeClientIstStatus(DEFAULT_RULES, serverOffsetMs);

  const tomorrowDocId = `${uid}_${ist.tomorrowDateStr}`;
  const tomorrowRef = doc(db, 'meal_records', tomorrowDocId);
  let exists = false;
  try {
    const snap = await getDoc(tomorrowRef);
    exists = snap.exists();
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `meal_records/${tomorrowDocId}`);
  }
  if (exists) return;

  const batch = writeBatch(db);
  const todayId = `${uid}_${ist.istDateStr}`;
  const todayRef = doc(db, 'meal_records', todayId);
  const todaySnap = await safeGetDoc(todayRef, `meal_records/${todayId}`);
  if (!todaySnap || !todaySnap.exists()) {
    batch.set(todayRef, {
      id: todayId,
      studentUid: uid,
      studentId,
      studentName: name,
      hostel: effectiveHostel,
      date: ist.istDateStr,
      dateInt: dateStrToInt(ist.istDateStr),
      lunch: true,
      dinner: true,
      secretaryOverride: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  batch.set(tomorrowRef, {
    id: tomorrowDocId,
    studentUid: uid,
    studentId,
    studentName: name,
    hostel: effectiveHostel,
    date: ist.tomorrowDateStr,
    dateInt: dateStrToInt(ist.tomorrowDateStr),
    lunch: true,
    dinner: true,
    secretaryOverride: false,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  if (isBootstrapAdmin) {
    for (let offset = 12; offset >= 1; offset--) {
      const d = addDaysIst(ist.istDateStr, -offset);
      const id = `${uid}_${d}`;
      const pastRef = doc(db, 'meal_records', id);
      const pastSnap = await safeGetDoc(pastRef, `meal_records/${id}`);
      if (!pastSnap || !pastSnap.exists()) {
        batch.set(pastRef, {
          id,
          studentUid: uid,
          studentId,
          studentName: name,
          hostel: effectiveHostel,
          date: d,
          dateInt: dateStrToInt(d),
          lunch: true,
          dinner: offset !== 3 && offset !== 8,
          secretaryOverride: false,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    }
  }

  const notifStamp = Date.now();
  const notif1Id = `NOTIF_INIT_${uid.slice(0, 8)}_${notifStamp}_1`;
  const notif2Id = `NOTIF_INIT_${uid.slice(0, 8)}_${notifStamp}_2`;
  batch.set(doc(db, 'notifications', notif1Id), {
    id: notif1Id,
    recipientUid: uid,
    title: 'December Mess Managers Active',
    body: '2 Boys (Hostel 1 & 2) and 2 Girls (Ladies Hostel) managers are active through 31 Dec 2026.',
    category: 'rotation',
    read: false,
    createdAt: serverTimestamp(),
  });
  batch.set(doc(db, 'notifications', notif2Id), {
    id: notif2Id,
    recipientUid: uid,
    title: 'Meal Cutoff Reminder (IST)',
    body: 'Lunch locks 10:30 PM previous day; Dinner locks 4:00 PM same day.',
    category: 'announcement',
    read: false,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'student_starter_batch');
  }
}

export function subscribeSystemSettings(onData: (rules: MessRulesConfig) => void): () => void {
  const ref = doc(db, 'system_settings', 'mess_config');
  return onSnapshot(
    ref,
    (snap) => {
      if (snap.exists()) {
        onData(snap.data() as MessRulesConfig);
      } else {
        onData(DEFAULT_RULES);
      }
    },
    (error) => {
      handleFirestoreError(error, OperationType.GET, 'system_settings/mess_config');
    },
  );
}

export function subscribeAnnouncements(onData: (items: Announcement[]) => void): () => void {
  const q = query(collection(db, 'announcements'), limit(50));
  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs.map((d) => {
        const raw = d.data();
        return {
          id: String(raw.id || d.id),
          title: String(raw.title || ''),
          dateLabel: String(raw.dateLabel || ''),
          body: String(raw.body || ''),
          author: String(raw.authorName || 'Mess Secretary'),
          createdAt: tsToIso(raw.createdAt),
          priority: raw.priority === 'urgent' ? 'urgent' : 'normal',
        } as Announcement;
      });
      rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      onData(rows);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, 'announcements');
    },
  );
}

export function subscribeManagerRotations(onData: (items: ManagerRotationSlot[]) => void): () => void {
  const q = query(collection(db, 'manager_rotation'), limit(40));
  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs.map((d) => {
        const raw = d.data();
        return {
          rotationId: String(raw.rotationId || d.id),
          slotId: String(raw.slotId || 'ROT-B1'),
          monthKey: String(raw.monthKey || '2026-12'),
          monthLabel: String(raw.monthLabel || 'Dec 2026'),
          gender: raw.gender === 'female' ? 'female' : 'male',
          wing: raw.wing === 'Girls' ? 'Girls' : 'Boys',
          hostel: (raw.hostel || 'Hostel 1') as HostelName,
          managerId: String(raw.managerId || ''),
          managerName: String(raw.managerName || ''),
          studentRefId: String(raw.studentRefId || ''),
          startDate: String(raw.startDate || '2026-12-01'),
          endDate: String(raw.endDate || '2026-12-31'),
          expiresAtLabel: String(raw.expiresAtLabel || '31 Dec 2026 • 11:59 PM IST'),
          active: Boolean(raw.active),
        } as ManagerRotationSlot;
      });
      rows.sort((a, b) => b.monthKey.localeCompare(a.monthKey) || a.slotId.localeCompare(b.slotId));
      onData(rows);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, 'manager_rotation');
    },
  );
}

export function subscribeMenus(onData: (items: DailyMenu[]) => void): () => void {
  const q = query(collection(db, 'menus'), limit(30));
  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs.map((d) => {
        const raw = d.data();
        return {
          date: String(raw.date || d.id),
          lunchMenu: String(raw.lunchMenu || ''),
          dinnerMenu: String(raw.dinnerMenu || ''),
        } as DailyMenu;
      });
      rows.sort((a, b) => a.date.localeCompare(b.date));
      onData(rows);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, 'menus');
    },
  );
}

export function subscribeUserNotifications(uid: string, onData: (items: NotificationItem[]) => void): () => void {
  const q = query(collection(db, 'notifications'), where('recipientUid', '==', uid), limit(40));
  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs.map((d) => {
        const raw = d.data();
        return {
          id: String(raw.id || d.id),
          recipientUid: String(raw.recipientUid || uid),
          title: String(raw.title || ''),
          body: String(raw.body || ''),
          category: (raw.category || 'announcement') as NotificationItem['category'],
          read: Boolean(raw.read),
          createdAt: tsToIso(raw.createdAt),
        };
      });
      rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      onData(rows);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, 'notifications');
    },
  );
}

export function subscribeStudentMealRecords(
  uid: string,
  onData: (items: FirestoreMealRecord[]) => void,
): () => void {
  const q = query(collection(db, 'meal_records'), where('studentUid', '==', uid), limit(60));
  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs.map((d) => {
        const raw = d.data();
        return {
          id: String(raw.id || d.id),
          studentUid: String(raw.studentUid || uid),
          studentId: String(raw.studentId || ''),
          studentName: String(raw.studentName || ''),
          hostel: (raw.hostel || 'Hostel 2') as HostelName,
          date: String(raw.date || ''),
          dateInt: Number(raw.dateInt || 0),
          lunch: Boolean(raw.lunch),
          dinner: Boolean(raw.dinner),
          secretaryOverride: Boolean(raw.secretaryOverride),
          overrideReason: raw.overrideReason ? String(raw.overrideReason) : undefined,
          updatedAt: tsToIso(raw.updatedAt),
        } as FirestoreMealRecord;
      });
      rows.sort((a, b) => b.date.localeCompare(a.date));
      onData(rows);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, 'meal_records');
    },
  );
}

export function subscribeAllMealRecords(onData: (items: FirestoreMealRecord[]) => void): () => void {
  const q = query(collection(db, 'meal_records'), limit(200));
  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs.map((d) => {
        const raw = d.data();
        return {
          id: String(raw.id || d.id),
          studentUid: String(raw.studentUid || ''),
          studentId: String(raw.studentId || ''),
          studentName: String(raw.studentName || ''),
          hostel: (raw.hostel || 'Hostel 2') as HostelName,
          date: String(raw.date || ''),
          dateInt: Number(raw.dateInt || 0),
          lunch: Boolean(raw.lunch),
          dinner: Boolean(raw.dinner),
          secretaryOverride: Boolean(raw.secretaryOverride),
          overrideReason: raw.overrideReason ? String(raw.overrideReason) : undefined,
          updatedAt: tsToIso(raw.updatedAt),
        } as FirestoreMealRecord;
      });
      onData(rows);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, 'meal_records');
    },
  );
}

function mapFineDoc(id: string, raw: Record<string, unknown>): FirestoreFineRecord {
  return {
    id: String(raw.id || id),
    studentId: String(raw.studentId || ''),
    studentUid: String(raw.studentUid || ''),
    studentName: String(raw.studentName || ''),
    hostel: (raw.hostel || 'Hostel 2') as HostelName,
    category: (raw.category || 'Food wastage') as FineCategory,
    reason: String(raw.reason || ''),
    amount: Number(raw.amount || 0),
    paidAmount: Number(raw.paidAmount || 0),
    dateLabel: String(raw.dateLabel || ''),
    createdAt: tsToIso(raw.createdAt),
    managerId: String(raw.managerId || ''),
    reportedBy: String(raw.reportedByName || ''),
    reportedByUid: String(raw.reportedByUid || ''),
    reportedByName: String(raw.reportedByName || ''),
    approvalStatus: (raw.approvalStatus || 'pending_approval') as FineApprovalStatus,
    paymentStatus: (raw.paymentStatus || 'Pending') as FinePaymentStatus,
    reviewedBy: raw.reviewedBy ? String(raw.reviewedBy) : undefined,
    reviewNote: raw.reviewNote ? String(raw.reviewNote) : undefined,
  };
}

export function subscribeStudentFineRecords(
  uid: string,
  onData: (items: FirestoreFineRecord[]) => void,
): () => void {
  const q = query(collection(db, 'fine_records'), where('studentUid', '==', uid), limit(50));
  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs.map((d) => mapFineDoc(d.id, d.data()));
      rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      onData(rows);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, 'fine_records');
    },
  );
}

export function subscribeAllFineRecords(onData: (items: FirestoreFineRecord[]) => void): () => void {
  const q = query(collection(db, 'fine_records'), limit(100));
  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs.map((d) => mapFineDoc(d.id, d.data()));
      rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      onData(rows);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, 'fine_records');
    },
  );
}

export function subscribeStudentFinePayments(
  uid: string,
  onData: (items: FinePayment[]) => void,
): () => void {
  const q = query(collection(db, 'fine_payments'), where('studentUid', '==', uid), limit(50));
  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs.map((d) => {
        const raw = d.data();
        return {
          id: String(raw.id || d.id),
          fineId: String(raw.fineId || ''),
          studentUid: String(raw.studentUid || uid),
          studentId: String(raw.studentId || ''),
          studentName: String(raw.studentName || ''),
          amount: Number(raw.amount || 0),
          paymentRef: String(raw.paymentRef || ''),
          method: (raw.method || 'UPI') as FinePayment['method'],
          recordedByUid: String(raw.recordedByUid || ''),
          createdAt: tsToIso(raw.createdAt),
        };
      });
      rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      onData(rows);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, 'fine_payments');
    },
  );
}

export function subscribeAllFinePayments(onData: (items: FinePayment[]) => void): () => void {
  const q = query(collection(db, 'fine_payments'), limit(100));
  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs.map((d) => {
        const raw = d.data();
        return {
          id: String(raw.id || d.id),
          fineId: String(raw.fineId || ''),
          studentUid: String(raw.studentUid || ''),
          studentId: String(raw.studentId || ''),
          studentName: String(raw.studentName || ''),
          amount: Number(raw.amount || 0),
          paymentRef: String(raw.paymentRef || ''),
          method: (raw.method || 'UPI') as FinePayment['method'],
          recordedByUid: String(raw.recordedByUid || ''),
          createdAt: tsToIso(raw.createdAt),
        };
      });
      rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      onData(rows);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, 'fine_payments');
    },
  );
}

export function subscribeStudentsRoster(onData: (items: StudentRecordItem[]) => void): () => void {
  const q = query(collection(db, 'students'), limit(100));
  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs.map((d) => {
        const raw = d.data();
        return {
          studentId: String(raw.studentId || d.id),
          uid: raw.uid ? String(raw.uid) : undefined,
          name: String(raw.name || ''),
          hostel: (raw.hostel || 'Hostel 2') as HostelName,
          room: String(raw.room || 'Room 101'),
          department: String(raw.department || 'B.Sc. Agriculture'),
          gender: (raw.gender === 'female' ? 'female' : 'male') as 'male' | 'female',
          paidDuesTotal: Number(raw.paidDuesTotal || 0),
          active: Boolean(raw.active),
        };
      });
      rows.sort((a, b) => a.studentId.localeCompare(b.studentId));
      onData(rows);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, 'students');
    },
  );
}

export function subscribeAuditLogs(onData: (items: AuditLogEntry[]) => void): () => void {
  const q = query(collection(db, 'audit_logs'), limit(80));
  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs.map((d) => {
        const raw = d.data();
        return {
          id: String(raw.id || d.id),
          action: String(raw.action || ''),
          targetCollection: String(raw.targetCollection || ''),
          targetId: String(raw.targetId || ''),
          actorUid: String(raw.actorUid || ''),
          actorName: String(raw.actorName || ''),
          actorRole: (raw.actorRole || 'secretary') as UserRole,
          details: String(raw.details || ''),
          createdAt: tsToIso(raw.createdAt),
        };
      });
      rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      onData(rows);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, 'audit_logs');
    },
  );
}

export async function toggleMealInFirestore(params: {
  profile: FirestoreUserProfile;
  dateStr: string;
  mealType: 'lunch' | 'dinner';
  nextValue: boolean;
  rules: MessRulesConfig;
  serverOffsetMs: number;
}): Promise<string> {
  const { profile, dateStr, mealType, nextValue, rules, serverOffsetMs } = params;

  const recordId = `${profile.uid}_${dateStr}`;
  const ref = doc(db, 'meal_records', recordId);
  const effectiveHostel: HostelName =
    profile.hostel === 'Mess Secretary Office' ? 'Hostel 2' : profile.hostel;

  let exists = false;
  let currentMealVal: boolean | undefined;
  try {
    const snap = await getDoc(ref);
    exists = snap.exists();
    if (snap.exists()) {
      currentMealVal = Boolean(snap.data()[mealType]);
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `meal_records/${recordId}`);
  }

  const windowCheck = validateMealToggleWindow({
    dateStr,
    mealType,
    nextValue,
    currentValue: currentMealVal,
    rules,
    serverOffsetMs,
  });
  if (!windowCheck.allowed) {
    throw new Error(windowCheck.error || 'Meal change rejected by IST deadline policy.');
  }

  try {
    if (exists) {
      await updateDoc(ref, {
        [mealType]: nextValue,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        id: recordId,
        studentUid: profile.uid,
        studentId: profile.portalId,
        studentName: profile.name,
        hostel: effectiveHostel,
        date: dateStr,
        dateInt: dateStrToInt(dateStr),
        lunch: mealType === 'lunch' ? nextValue : true,
        dinner: mealType === 'dinner' ? nextValue : true,
        secretaryOverride: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `meal_records/${recordId}`);
  }

  const label = mealType === 'lunch' ? 'Lunch' : 'Dinner';
  const msg = `${label} (${formatBadgeDate(dateStr)}) ${nextValue ? 'confirmed ON' : 'turned OFF'} before IST cutoff.`;

  await writeAuditLog({
    action: `MEAL_${mealType.toUpperCase()}_${nextValue ? 'ON' : 'OFF'}`,
    targetCollection: 'meal_records',
    targetId: recordId,
    actorUid: profile.uid,
    actorName: profile.name,
    actorRole: profile.role,
    details: msg,
  });

  const notifId = `NOTIF_${Date.now()}`;
  try {
    await setDoc(doc(db, 'notifications', notifId), {
      id: notifId,
      recipientUid: profile.uid,
      title: `${label} ${nextValue ? 'ON' : 'OFF'} (${formatBadgeDate(dateStr)})`,
      body: msg,
      category: 'meal',
      read: false,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    console.warn('Meal notification insert failed:', err instanceof Error ? err.message : String(err));
  }

  return msg;
}

export async function secretaryOverrideMealInFirestore(params: {
  secretary: FirestoreUserProfile;
  student: StudentRecordItem;
  dateStr: string;
  lunch: boolean;
  dinner: boolean;
  reason: string;
}): Promise<string> {
  const { secretary, student, dateStr, lunch, dinner, reason } = params;
  const studentUid = student.uid || `roster_${student.studentId}`;
  const recordId = `${studentUid}_${dateStr}`;
  const ref = doc(db, 'meal_records', recordId);

  let exists = false;
  try {
    const snap = await getDoc(ref);
    exists = snap.exists();
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `meal_records/${recordId}`);
  }

  try {
    if (exists) {
      await updateDoc(ref, {
        lunch,
        dinner,
        secretaryOverride: true,
        overrideReason: reason.trim(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        id: recordId,
        studentUid,
        studentId: student.studentId,
        studentName: student.name,
        hostel: student.hostel,
        date: dateStr,
        dateInt: dateStrToInt(dateStr),
        lunch,
        dinner,
        secretaryOverride: true,
        overrideReason: reason.trim(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `meal_records/${recordId}`);
  }

  const msg = `Secretary override applied for ${student.name} (${formatBadgeDate(dateStr)}): Lunch=${lunch ? 'ON' : 'OFF'}, Dinner=${dinner ? 'ON' : 'OFF'}.`;
  await writeAuditLog({
    action: 'SECRETARY_MEAL_OVERRIDE',
    targetCollection: 'meal_records',
    targetId: recordId,
    actorUid: secretary.uid,
    actorName: secretary.name,
    actorRole: 'secretary',
    details: `${msg} Reason: ${reason.trim()}`,
  });

  return msg;
}

export async function markNotificationRead(notificationId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'notifications', notificationId), { read: true });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `notifications/${notificationId}`);
  }
}

export async function recordFinePaymentInFirestore(params: {
  actor: FirestoreUserProfile;
  fine: FirestoreFineRecord;
  amount: number;
  paymentRef: string;
  method: FinePayment['method'];
}): Promise<string> {
  const { actor, fine, amount, paymentRef, method } = params;
  const remaining = Math.max(0, fine.amount - fine.paidAmount);
  const cleanAmount = Math.min(remaining, Math.max(1, Number(amount)));
  const paymentId = `PAY-${Date.now()}`;
  const cleanRef = paymentRef.trim() || `UPI-BCKV-${Date.now().toString().slice(-6)}`;

  try {
    await setDoc(doc(db, 'fine_payments', paymentId), {
      id: paymentId,
      fineId: fine.id,
      studentUid: fine.studentUid,
      studentId: fine.studentId,
      studentName: fine.studentName,
      amount: cleanAmount,
      paymentRef: cleanRef,
      method,
      recordedByUid: actor.uid,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `fine_payments/${paymentId}`);
  }

  // Secretary immediately reconciles fine_records paymentStatus
  if (actor.role === 'secretary') {
    try {
      const nextPaid = Math.min(fine.amount, fine.paidAmount + cleanAmount);
      const nextStatus: FinePaymentStatus = nextPaid >= fine.amount ? 'Paid' : 'Partially Paid';
      await updateDoc(doc(db, 'fine_records', fine.id), {
        paidAmount: nextPaid,
        paymentStatus: nextStatus,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      console.warn('Fine reconciliation update failed:', err instanceof Error ? err.message : String(err));
    }
  }

  await writeAuditLog({
    action: 'FINE_PAYMENT_RECORDED',
    targetCollection: 'fine_payments',
    targetId: paymentId,
    actorUid: actor.uid,
    actorName: actor.name,
    actorRole: actor.role,
    details: `Recorded ₹${cleanAmount} (${method}) for ${fine.id} (${cleanRef}).`,
  });

  return `Recorded ₹${cleanAmount} payment (${cleanRef}) for fine ${fine.id}.`;
}

export async function submitFineReportInFirestore(params: {
  reporter: FirestoreUserProfile;
  student: StudentRecordItem;
  category: FineCategory;
  reason: string;
  amount: number;
  serverOffsetMs: number;
}): Promise<string> {
  const { reporter, student, category, reason, amount, serverOffsetMs } = params;
  const targetUid = student.uid || `roster_${student.studentId}`;
  const fineCheck = validateFineSubmission({
    reporterUid: reporter.uid,
    reporterPortalId: reporter.portalId,
    targetStudentUid: targetUid,
    targetStudentId: student.studentId,
    category,
    reason,
    amount: Number(amount),
  });
  if (!fineCheck.valid) {
    throw new Error(fineCheck.error || 'Invalid fine submission.');
  }

  const ist = computeClientIstStatus(DEFAULT_RULES, serverOffsetMs);
  const fineId = `FINE-${Date.now()}`;

  try {
    await setDoc(doc(db, 'fine_records', fineId), {
      id: fineId,
      studentUid: targetUid,
      studentId: student.studentId,
      studentName: student.name,
      hostel: student.hostel,
      category,
      reason: reason.trim(),
      amount: Number(amount),
      paidAmount: 0,
      dateLabel: formatDisplayDate(ist.istDateStr),
      managerId: reporter.portalId,
      reportedByUid: reporter.uid,
      reportedByName: `${reporter.name} (${reporter.portalId})`,
      approvalStatus: 'pending_approval',
      paymentStatus: 'Pending',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `fine_records/${fineId}`);
  }

  await writeAuditLog({
    action: 'FINE_REPORT_SUBMITTED',
    targetCollection: 'fine_records',
    targetId: fineId,
    actorUid: reporter.uid,
    actorName: reporter.name,
    actorRole: reporter.role,
    details: `Submitted ${category} fine of ₹${amount} for ${student.name} (${student.studentId}).`,
  });

  return `Fine report ${fineId} submitted for ${student.name} (₹${amount}) — awaiting Secretary approval.`;
}

export async function reviewFineInFirestore(params: {
  secretary: FirestoreUserProfile;
  fine: FirestoreFineRecord;
  decision: 'approved' | 'rejected' | 'waived';
  modifiedAmount?: number;
  reviewNote?: string;
}): Promise<string> {
  const { secretary, fine, decision, modifiedAmount, reviewNote } = params;
  if (secretary.role !== 'secretary') {
    throw new Error('Only the Mess Secretary is authorized to approve, reject, modify, or waive fines.');
  }

  const nextState = computeNextFineReviewState({
    decision,
    originalAmount: fine.amount,
    paidAmount: fine.paidAmount,
    modifiedAmount,
  });

  const reviewedBy =
    decision === 'approved'
      ? 'Approved by Secretary'
      : decision === 'waived'
        ? 'Waived by Secretary'
        : 'Rejected by Secretary';

  try {
    await updateDoc(doc(db, 'fine_records', fine.id), {
      amount: nextState.amount,
      approvalStatus: nextState.approvalStatus,
      paymentStatus: nextState.paymentStatus,
      reviewedBy,
      reviewNote: (reviewNote || reviewedBy).trim(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `fine_records/${fine.id}`);
  }

  await writeAuditLog({
    action: `FINE_${decision.toUpperCase()}`,
    targetCollection: 'fine_records',
    targetId: fine.id,
    actorUid: secretary.uid,
    actorName: secretary.name,
    actorRole: 'secretary',
    details: `${reviewedBy} for ${fine.studentId} (₹${nextState.amount}).`,
  });

  try {
    const notifId = `NOTIF_FINE_${Date.now()}`;
    await setDoc(doc(db, 'notifications', notifId), {
      id: notifId,
      recipientUid: fine.studentUid,
      title: `Fine ${decision === 'approved' ? 'Approved' : decision === 'waived' ? 'Waived' : 'Rejected'}`,
      body: `${fine.category} (₹${nextState.amount}) — ${reviewedBy}.`,
      category: 'fine',
      read: false,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    console.warn('Fine notification insert failed:', err instanceof Error ? err.message : String(err));
  }

  return `Fine ${fine.id} ${decision} (₹${nextState.amount}).`;
}

export async function updateDailyMenuInFirestore(params: {
  date: string;
  lunchMenu: string;
  dinnerMenu: string;
  updatedBy: string;
}): Promise<void> {
  try {
    await setDoc(doc(db, 'menus', params.date), {
      date: params.date,
      lunchMenu: params.lunchMenu.trim(),
      dinnerMenu: params.dinnerMenu.trim(),
      updatedBy: params.updatedBy,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `menus/${params.date}`);
  }
}

export async function updateRotationSlotInFirestore(params: {
  secretary: FirestoreUserProfile;
  slot: ManagerRotationSlot;
  newStudent?: StudentRecordItem;
  active?: boolean;
}): Promise<void> {
  const { secretary, slot, newStudent, active } = params;
  const nextName = newStudent ? newStudent.name : slot.managerName;
  const nextStudentId = newStudent ? newStudent.studentId : slot.studentRefId;
  const nextActive = typeof active === 'boolean' ? active : slot.active;

  try {
    await updateDoc(doc(db, 'manager_rotation', slot.rotationId), {
      managerName: nextName,
      studentRefId: nextStudentId,
      active: nextActive,
      updatedAt: serverTimestamp(),
    });

    const mgrRef = doc(db, 'managers', slot.managerId);
    const mgrSnap = await safeGetDoc(mgrRef, `managers/${slot.managerId}`);

    await setDoc(
      mgrRef,
      {
        managerId: slot.managerId,
        studentRefId: nextStudentId,
        name: nextName,
        gender: slot.gender,
        hostel: slot.hostel,
        monthKey: slot.monthKey,
        active: nextActive,
        expiresAtLabel: slot.expiresAtLabel,
        updatedAt: serverTimestamp(),
      },
      { merge: true },
    );

    if (!nextActive && mgrSnap?.exists()) {
      const boundUid = String(mgrSnap.data().uid || '');
      if (boundUid && !boundUid.startsWith('roster_') && boundUid !== secretary.uid) {
        const linkedUserRef = doc(db, 'users', boundUid);
        const linkedUserSnap = await safeGetDoc(linkedUserRef, `users/${boundUid}`);
        if (linkedUserSnap?.exists() && linkedUserSnap.data().role === 'manager') {
          await updateDoc(linkedUserRef, {
            role: 'student',
            updatedAt: serverTimestamp(),
          });
        }
      }
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `manager_rotation/${slot.rotationId}`);
  }

  await writeAuditLog({
    action: 'MANAGER_ROTATION_UPDATED',
    targetCollection: 'manager_rotation',
    targetId: slot.rotationId,
    actorUid: secretary.uid,
    actorName: secretary.name,
    actorRole: 'secretary',
    details: `${slot.slotId} (${slot.monthLabel}): ${nextName} (${nextStudentId}), active=${nextActive}`,
  });
}

export async function rotateToNextMonthInFirestore(params: {
  secretary: FirestoreUserProfile;
  currentRotations: ManagerRotationSlot[];
  nextMonthKey: string; // e.g. 2027-01
  nextMonthLabel: string; // e.g. Jan 2027
  nextEndDate: string; // e.g. 2027-01-31
  nextExpiresLabel: string; // e.g. 31 Jan 2027 • 11:59 PM IST
  appointments: Record<'ROT-B1' | 'ROT-B2' | 'ROT-G1' | 'ROT-G2', StudentRecordItem>;
}): Promise<void> {
  const { secretary, currentRotations, nextMonthKey, nextMonthLabel, nextEndDate, nextExpiresLabel, appointments } =
    params;

  const slotConfigs: Array<{
    slotId: 'ROT-B1' | 'ROT-B2' | 'ROT-G1' | 'ROT-G2';
    gender: 'male' | 'female';
    wing: 'Boys' | 'Girls';
    hostel: HostelName;
    mgrPrefix: string;
  }> = [
    { slotId: 'ROT-B1', gender: 'male', wing: 'Boys', hostel: 'Hostel 1', mgrPrefix: 'MGR-B1' },
    { slotId: 'ROT-B2', gender: 'male', wing: 'Boys', hostel: 'Hostel 2', mgrPrefix: 'MGR-B2' },
    { slotId: 'ROT-G1', gender: 'female', wing: 'Girls', hostel: 'Ladies Hostel', mgrPrefix: 'MGR-G1' },
    { slotId: 'ROT-G2', gender: 'female', wing: 'Girls', hostel: 'Ladies Hostel', mgrPrefix: 'MGR-G2' },
  ];

  const shortSuffix = nextMonthKey.replace('-', '');
  const nextSlots: ManagerRotationSlot[] = slotConfigs.map((cfg) => {
    const stu = appointments[cfg.slotId];
    return {
      rotationId: `${nextMonthKey}_${cfg.slotId}`,
      slotId: cfg.slotId,
      monthKey: nextMonthKey,
      monthLabel: nextMonthLabel,
      gender: cfg.gender,
      wing: cfg.wing,
      hostel: cfg.hostel,
      managerId: `${cfg.mgrPrefix}-${shortSuffix}`,
      managerName: stu.name,
      studentRefId: stu.studentId,
      startDate: `${nextMonthKey}-01`,
      endDate: nextEndDate,
      expiresAtLabel: nextExpiresLabel,
      active: true,
    };
  });

  const cohortCheck = validateFourManagerCohort(nextSlots);
  if (!cohortCheck.valid) {
    throw new Error(cohortCheck.error || 'Monthly rotation requires 2 male and 2 female managers.');
  }

  const batch = writeBatch(db);

  // Expire prior active rotation slots while preserving history and revoking previous manager privileges
  for (const prev of currentRotations) {
    if (prev.active && prev.monthKey !== nextMonthKey) {
      batch.update(doc(db, 'manager_rotation', prev.rotationId), {
        active: false,
        updatedAt: serverTimestamp(),
      });
      const prevMgrRef = doc(db, 'managers', prev.managerId);
      batch.update(prevMgrRef, {
        active: false,
        updatedAt: serverTimestamp(),
      });

      const prevMgrSnap = await safeGetDoc(prevMgrRef, `managers/${prev.managerId}`);
      const boundUid = prevMgrSnap?.exists() ? String(prevMgrSnap.data().uid || '') : '';
      if (boundUid && !boundUid.startsWith('roster_') && boundUid !== secretary.uid) {
        const linkedUserRef = doc(db, 'users', boundUid);
        const linkedUserSnap = await safeGetDoc(linkedUserRef, `users/${boundUid}`);
        if (linkedUserSnap?.exists() && linkedUserSnap.data().role === 'manager') {
          batch.update(linkedUserRef, {
            role: 'student',
            updatedAt: serverTimestamp(),
          });
        }
      }
    }
  }

  for (const nextSlot of nextSlots) {
    batch.set(doc(db, 'manager_rotation', nextSlot.rotationId), {
      ...nextSlot,
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'managers', nextSlot.managerId), {
      managerId: nextSlot.managerId,
      studentRefId: nextSlot.studentRefId,
      name: nextSlot.managerName,
      gender: nextSlot.gender,
      hostel: nextSlot.hostel,
      monthKey: nextSlot.monthKey,
      active: true,
      expiresAtLabel: nextSlot.expiresAtLabel,
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'manager_rotation_rollover');
  }

  await writeAuditLog({
    action: 'MONTHLY_MANAGER_ROTATION',
    targetCollection: 'manager_rotation',
    targetId: nextMonthKey,
    actorUid: secretary.uid,
    actorName: secretary.name,
    actorRole: 'secretary',
    details: `Activated 4-manager cohort (2 male, 2 female) for ${nextMonthLabel}; expired prior month permissions.`,
  });
}

export async function publishAnnouncementInFirestore(params: {
  author: FirestoreUserProfile;
  title: string;
  body: string;
  priority: 'normal' | 'urgent';
  serverOffsetMs: number;
}): Promise<void> {
  const ist = computeClientIstStatus(DEFAULT_RULES, params.serverOffsetMs);
  const id = `ANN-${Date.now()}`;
  try {
    await setDoc(doc(db, 'announcements', id), {
      id,
      title: params.title.trim(),
      dateLabel: formatBadgeDate(ist.istDateStr),
      body: params.body.trim(),
      authorName: params.author.name,
      authorUid: params.author.uid,
      priority: params.priority,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `announcements/${id}`);
  }
}

export async function deleteAnnouncementInFirestore(id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'announcements', id));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `announcements/${id}`);
  }
}

export async function updateSystemSettingsInFirestore(
  secretary: FirestoreUserProfile,
  rules: MessRulesConfig,
): Promise<void> {
  try {
    await setDoc(doc(db, 'system_settings', 'mess_config'), {
      ...rules,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'system_settings/mess_config');
  }

  await writeAuditLog({
    action: 'SYSTEM_SETTINGS_UPDATED',
    targetCollection: 'system_settings',
    targetId: 'mess_config',
    actorUid: secretary.uid,
    actorName: secretary.name,
    actorRole: 'secretary',
    details: `Updated cutoffs (${rules.lunchCutoffHour}:${rules.lunchCutoffMinute} / ${rules.dinnerCutoffHour}:${rules.dinnerCutoffMinute}), fine ₹${rules.wastageFineDefault}, rate ₹${rules.perMealRate}.`,
  });
}
