import { initializeApp } from 'firebase-admin/app';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { getMessaging } from 'firebase-admin/messaging';
import { onDocumentCreated } from 'firebase-functions/v2/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { onSchedule } from 'firebase-functions/v2/scheduler';

initializeApp();

// Matches the named Firestore database provisioned for BCKV Smart Mess
const DATABASE_ID = process.env.FIRESTORE_DATABASE_ID || 'ai-studio-efa2af61-4ae3-48ac-ba55-0b06eb4ca3ea';
const db = getFirestore(DATABASE_ID);
const messaging = getMessaging();

const IST_OFFSET_MS = 330 * 60 * 1000;
const FINE_CATEGORIES = [
  'Late meal cancellation',
  'Food wastage',
  'Mess rule violations',
  'Other violations',
] as const;

function getIstParts(nowMs = Date.now()) {
  const ist = new Date(nowMs + IST_OFFSET_MS);
  const year = ist.getUTCFullYear();
  const month = ist.getUTCMonth() + 1;
  const day = ist.getUTCDate();
  const hour = ist.getUTCHours();
  const minute = ist.getUTCMinutes();
  const pad = (n: number) => String(n).padStart(2, '0');
  const todayStr = `${year}-${pad(month)}-${pad(day)}`;
  const tom = new Date(ist.getTime() + 24 * 60 * 60 * 1000);
  const tomorrowStr = `${tom.getUTCFullYear()}-${pad(tom.getUTCMonth() + 1)}-${pad(tom.getUTCDate())}`;
  return {
    todayStr,
    tomorrowStr,
    todayInt: year * 10000 + month * 100 + day,
    tomorrowInt:
      tom.getUTCFullYear() * 10000 + (tom.getUTCMonth() + 1) * 100 + tom.getUTCDate(),
    hour,
    minute,
    monthKey: `${year}-${pad(month)}`,
  };
}

function dateStrToInt(dateStr: string): number {
  return Number(dateStr.replace(/-/g, ''));
}

async function getCallerProfile(uid: string) {
  const snap = await db.collection('users').doc(uid).get();
  if (!snap.exists) {
    throw new HttpsError('permission-denied', 'User profile not initialized.');
  }
  return snap.data() as {
    uid: string;
    portalId: string;
    name: string;
    role: 'student' | 'manager' | 'secretary';
    hostel: string;
    active: boolean;
  };
}

async function sendPushToUser(uid: string, title: string, body: string, category: string) {
  const notifId = `NOTIF_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
  await db.collection('notifications').doc(notifId).set({
    id: notifId,
    recipientUid: uid,
    title,
    body,
    category,
    read: false,
    createdAt: FieldValue.serverTimestamp(),
  });

  const privSnap = await db.collection('users').doc(uid).collection('private').doc('info').get();
  const fcmToken = privSnap.exists ? privSnap.data()?.fcmToken : undefined;
  if (typeof fcmToken === 'string' && fcmToken.length > 10) {
    try {
      await messaging.send({
        token: fcmToken,
        notification: { title, body },
        data: { category },
      });
    } catch {
      // Token may be expired or revoked
    }
  }
}

export const toggleMealStatus = onCall({ region: 'asia-south1' }, async (request) => {
  if (!request.auth) {
    throw new HttpsError('unauthenticated', 'Authentication required.');
  }
  const uid = request.auth.uid;
  const profile = await getCallerProfile(uid);

  const { dateStr, mealType, nextValue } = request.data as {
    dateStr?: string;
    mealType?: 'lunch' | 'dinner';
    nextValue?: boolean;
  };

  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    throw new HttpsError('invalid-argument', 'Valid YYYY-MM-DD dateStr required.');
  }
  if (mealType !== 'lunch' && mealType !== 'dinner') {
    throw new HttpsError('invalid-argument', 'mealType must be lunch or dinner.');
  }
  if (typeof nextValue !== 'boolean') {
    throw new HttpsError('invalid-argument', 'nextValue boolean required.');
  }

  const settingsSnap = await db.collection('system_settings').doc('mess_config').get();
  const settings = settingsSnap.exists ? settingsSnap.data() : {};
  const lunchH = Number(settings?.lunchCutoffHour ?? 22);
  const lunchM = Number(settings?.lunchCutoffMinute ?? 30);
  const dinnerH = Number(settings?.dinnerCutoffHour ?? 16);
  const dinnerM = Number(settings?.dinnerCutoffMinute ?? 0);

  const ist = getIstParts();
  const targetInt = dateStrToInt(dateStr);

  if (mealType === 'lunch') {
    const allowed =
      targetInt > ist.tomorrowInt ||
      (targetInt === ist.tomorrowInt &&
        (ist.hour < lunchH || (ist.hour === lunchH && ist.minute < lunchM)));
    if (!allowed) {
      throw new HttpsError(
        'failed-precondition',
        'Lunch deadline (10:30 PM IST previous day) has passed.',
      );
    }
  } else {
    const allowed =
      targetInt > ist.todayInt ||
      (targetInt === ist.todayInt &&
        (ist.hour < dinnerH || (ist.hour === dinnerH && ist.minute < dinnerM)));
    if (!allowed) {
      throw new HttpsError(
        'failed-precondition',
        'Dinner deadline (4:00 PM IST same day) has passed.',
      );
    }
  }

  const recordId = `${uid}_${dateStr}`;
  const ref = db.collection('meal_records').doc(recordId);
  const existing = await ref.get();

  if (existing.exists) {
    await ref.update({
      [mealType]: nextValue,
      updatedAt: FieldValue.serverTimestamp(),
    });
  } else {
    await ref.set({
      id: recordId,
      studentUid: uid,
      studentId: profile.portalId,
      studentName: profile.name,
      hostel: profile.hostel === 'Mess Secretary Office' ? 'Hostel 2' : profile.hostel,
      date: dateStr,
      dateInt: targetInt,
      lunch: mealType === 'lunch' ? nextValue : true,
      dinner: mealType === 'dinner' ? nextValue : true,
      secretaryOverride: false,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
  }

  const msg = `${mealType === 'lunch' ? 'Lunch' : 'Dinner'} for ${dateStr} set ${nextValue ? 'ON' : 'OFF'}.`;
  await db.collection('audit_logs').add({
    id: `LOG_${Date.now()}`,
    action: `MEAL_${mealType.toUpperCase()}_${nextValue ? 'ON' : 'OFF'}`,
    targetCollection: 'meal_records',
    targetId: recordId,
    actorUid: uid,
    actorName: profile.name,
    actorRole: profile.role,
    details: msg,
    createdAt: FieldValue.serverTimestamp(),
  });

  await sendPushToUser(uid, 'Meal Status Updated', msg, 'meal');
  return { ok: true, message: msg };
});

export const secretaryOverrideMeal = onCall({ region: 'asia-south1' }, async (request) => {
  if (!request.auth) {
    throw new HttpsError('unauthenticated', 'Authentication required.');
  }
  const secretary = await getCallerProfile(request.auth.uid);
  if (secretary.role !== 'secretary' || !secretary.active) {
    throw new HttpsError('permission-denied', 'Only active Mess Secretary can override locked meals.');
  }

  const { studentId, dateStr, lunch, dinner, reason } = request.data as {
    studentId: string;
    dateStr: string;
    lunch: boolean;
    dinner: boolean;
    reason: string;
  };
  if (!studentId || !dateStr || !reason?.trim()) {
    throw new HttpsError('invalid-argument', 'studentId, dateStr, and reason are required.');
  }

  const stuSnap = await db.collection('students').doc(studentId).get();
  if (!stuSnap.exists) {
    throw new HttpsError('not-found', 'Student record not found.');
  }
  const stu = stuSnap.data()!;
  const studentUid = String(stu.uid || `roster_${studentId}`);
  const recordId = `${studentUid}_${dateStr}`;

  await db
    .collection('meal_records')
    .doc(recordId)
    .set(
      {
        id: recordId,
        studentUid,
        studentId,
        studentName: stu.name,
        hostel: stu.hostel,
        date: dateStr,
        dateInt: dateStrToInt(dateStr),
        lunch: Boolean(lunch),
        dinner: Boolean(dinner),
        secretaryOverride: true,
        overrideReason: reason.trim(),
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true },
    );

  await db.collection('audit_logs').add({
    id: `LOG_${Date.now()}`,
    action: 'SECRETARY_MEAL_OVERRIDE',
    targetCollection: 'meal_records',
    targetId: recordId,
    actorUid: secretary.uid,
    actorName: secretary.name,
    actorRole: 'secretary',
    details: `Override ${studentId} (${dateStr}): L=${lunch}, D=${dinner}. Reason: ${reason.trim()}`,
    createdAt: FieldValue.serverTimestamp(),
  });

  return { ok: true };
});

export const submitFineReport = onCall({ region: 'asia-south1' }, async (request) => {
  if (!request.auth) {
    throw new HttpsError('unauthenticated', 'Authentication required.');
  }
  const reporter = await getCallerProfile(request.auth.uid);
  if ((reporter.role !== 'manager' && reporter.role !== 'secretary') || !reporter.active) {
    throw new HttpsError('permission-denied', 'Only active Managers or Secretary can submit fines.');
  }

  const { studentId, category, reason, amount } = request.data as {
    studentId: string;
    category: (typeof FINE_CATEGORIES)[number];
    reason: string;
    amount: number;
  };
  if (!FINE_CATEGORIES.includes(category) || !studentId || !reason?.trim() || Number(amount) < 10) {
    throw new HttpsError('invalid-argument', 'Valid studentId, fine category, reason, and amount >= 10 required.');
  }

  const stuSnap = await db.collection('students').doc(studentId).get();
  if (!stuSnap.exists) {
    throw new HttpsError('not-found', 'Student not found.');
  }
  const stu = stuSnap.data()!;
  const fineId = `FINE-${Date.now()}`;
  const ist = getIstParts();

  await db.collection('fine_records').doc(fineId).set({
    id: fineId,
    studentUid: String(stu.uid || `roster_${studentId}`),
    studentId,
    studentName: stu.name,
    hostel: stu.hostel,
    category,
    reason: reason.trim(),
    amount: Number(amount),
    paidAmount: 0,
    dateLabel: ist.todayStr,
    managerId: reporter.portalId,
    reportedByUid: reporter.uid,
    reportedByName: `${reporter.name} (${reporter.portalId})`,
    approvalStatus: 'pending_approval',
    paymentStatus: 'Pending',
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  });

  return { ok: true, fineId };
});

export const reviewFineReport = onCall({ region: 'asia-south1' }, async (request) => {
  if (!request.auth) {
    throw new HttpsError('unauthenticated', 'Authentication required.');
  }
  const secretary = await getCallerProfile(request.auth.uid);
  if (secretary.role !== 'secretary' || !secretary.active) {
    throw new HttpsError('permission-denied', 'Managers cannot approve fines; only the Secretary can.');
  }

  const { fineId, decision, modifiedAmount, reviewNote } = request.data as {
    fineId: string;
    decision: 'approved' | 'rejected' | 'waived';
    modifiedAmount?: number;
    reviewNote?: string;
  };
  if (!fineId || !['approved', 'rejected', 'waived'].includes(decision)) {
    throw new HttpsError('invalid-argument', 'Valid fineId and decision required.');
  }

  const fineRef = db.collection('fine_records').doc(fineId);
  const fineSnap = await fineRef.get();
  if (!fineSnap.exists) {
    throw new HttpsError('not-found', 'Fine record not found.');
  }
  const fine = fineSnap.data()!;
  const nextAmount =
    typeof modifiedAmount === 'number' && modifiedAmount >= 10 ? modifiedAmount : Number(fine.amount);
  const nextPaymentStatus =
    decision === 'waived' || decision === 'rejected'
      ? 'Waived'
      : Number(fine.paidAmount || 0) >= nextAmount
        ? 'Paid'
        : Number(fine.paidAmount || 0) > 0
          ? 'Partially Paid'
          : 'Pending';

  await fineRef.update({
    amount: nextAmount,
    approvalStatus: decision,
    paymentStatus: nextPaymentStatus,
    reviewedBy: `Secretary (${secretary.name})`,
    reviewNote: (reviewNote || decision).trim(),
    updatedAt: FieldValue.serverTimestamp(),
  });

  await db.collection('audit_logs').add({
    id: `LOG_${Date.now()}`,
    action: `FINE_${decision.toUpperCase()}`,
    targetCollection: 'fine_records',
    targetId: fineId,
    actorUid: secretary.uid,
    actorName: secretary.name,
    actorRole: 'secretary',
    details: `${decision.toUpperCase()} fine ${fineId} (₹${nextAmount}) for ${fine.studentId}.`,
    createdAt: FieldValue.serverTimestamp(),
  });

  await sendPushToUser(
    String(fine.studentUid),
    `Fine ${decision.toUpperCase()}`,
    `${fine.category} (₹${nextAmount}) — ${decision} by Secretary.`,
    'fine',
  );

  return { ok: true };
});

export const recordFinePayment = onCall({ region: 'asia-south1' }, async (request) => {
  if (!request.auth) {
    throw new HttpsError('unauthenticated', 'Authentication required.');
  }
  const actor = await getCallerProfile(request.auth.uid);
  const { fineId, amount, paymentRef, method } = request.data as {
    fineId: string;
    amount: number;
    paymentRef: string;
    method: 'UPI' | 'Hostel Challan' | 'Cash';
  };

  const fineRef = db.collection('fine_records').doc(fineId);
  const fineSnap = await fineRef.get();
  if (!fineSnap.exists) {
    throw new HttpsError('not-found', 'Fine record not found.');
  }
  const fine = fineSnap.data()!;
  if (actor.role !== 'secretary' && actor.uid !== fine.studentUid) {
    throw new HttpsError('permission-denied', 'Cannot record payment for another student.');
  }
  if (fine.approvalStatus !== 'approved') {
    throw new HttpsError('failed-precondition', 'Only approved fines accept payments.');
  }

  const remaining = Math.max(0, Number(fine.amount) - Number(fine.paidAmount || 0));
  const cleanAmount = Math.min(remaining, Math.max(1, Number(amount)));
  const paymentId = `PAY-${Date.now()}`;

  await db.runTransaction(async (tx) => {
    tx.set(db.collection('fine_payments').doc(paymentId), {
      id: paymentId,
      fineId,
      studentUid: fine.studentUid,
      studentId: fine.studentId,
      studentName: fine.studentName,
      amount: cleanAmount,
      paymentRef: paymentRef.trim(),
      method,
      recordedByUid: actor.uid,
      createdAt: FieldValue.serverTimestamp(),
    });

    const nextPaid = Number(fine.paidAmount || 0) + cleanAmount;
    tx.update(fineRef, {
      paidAmount: nextPaid,
      paymentStatus: nextPaid >= Number(fine.amount) ? 'Paid' : 'Partially Paid',
      updatedAt: FieldValue.serverTimestamp(),
    });
  });

  await sendPushToUser(
    String(fine.studentUid),
    'Fine Payment Recorded',
    `₹${cleanAmount} received via ${method} (${paymentRef}) for ${fineId}.`,
    'fine',
  );

  return { ok: true, paymentId };
});

export const sendMealDeadlineReminders = onSchedule(
  {
    schedule: '30 15,22 * * *',
    timeZone: 'Asia/Kolkata',
    region: 'asia-south1',
  },
  async () => {
    const ist = getIstParts();
    const isLunchReminder = ist.hour >= 20;
    const title = isLunchReminder
      ? 'Lunch Cutoff at 10:30 PM IST'
      : 'Dinner Cutoff at 4:00 PM IST';
    const body = isLunchReminder
      ? 'Toggle tomorrow Lunch ON/OFF before 10:30 PM IST.'
      : 'Toggle tonight Dinner ON/OFF before 4:00 PM IST.';

    const usersSnap = await db.collection('users').where('active', '==', true).get();
    for (const u of usersSnap.docs) {
      await sendPushToUser(u.id, title, body, 'meal');
    }
  },
);

export const rotateMonthlyManagers = onSchedule(
  {
    schedule: '0 0 1 * *',
    timeZone: 'Asia/Kolkata',
    region: 'asia-south1',
  },
  async () => {
    const ist = getIstParts();
    const allRotations = await db.collection('manager_rotation').get();
    const batch = db.batch();

    for (const docSnap of allRotations.docs) {
      const data = docSnap.data();
      if (data.monthKey === ist.monthKey) {
        batch.update(docSnap.ref, { active: true, updatedAt: FieldValue.serverTimestamp() });
        if (data.managerId) {
          batch.set(
            db.collection('managers').doc(String(data.managerId)),
            { active: true, updatedAt: FieldValue.serverTimestamp() },
            { merge: true },
          );
        }
      } else if (data.active === true) {
        batch.update(docSnap.ref, { active: false, updatedAt: FieldValue.serverTimestamp() });
        if (data.managerId) {
          batch.set(
            db.collection('managers').doc(String(data.managerId)),
            { active: false, updatedAt: FieldValue.serverTimestamp() },
            { merge: true },
          );
        }
      }
    }

    await batch.commit();
  },
);

export const onAnnouncementCreated = onDocumentCreated(
  { document: 'announcements/{announcementId}', database: DATABASE_ID, region: 'asia-south1' },
  async (event) => {
    const data = event.data?.data();
    if (!data) return;
    const usersSnap = await db.collection('users').where('active', '==', true).get();
    for (const u of usersSnap.docs) {
      await sendPushToUser(
        u.id,
        String(data.title || 'New Mess Announcement'),
        String(data.body || ''),
        'announcement',
      );
    }
  },
);
