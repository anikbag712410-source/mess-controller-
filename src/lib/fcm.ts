import { getMessaging, getToken, isSupported, onMessage } from 'firebase/messaging';
import type { MessagePayload } from 'firebase/messaging';
import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { app, db } from './firebase.ts';
import { FCM_VAPID_KEY } from '../config/firebaseConfig.ts';
import { isCapacitorNative, registerNativePushForUser } from './nativeBridge.ts';

export interface FcmForegroundMessage {
  title: string;
  body: string;
}

export async function registerFcmForUser(
  uid: string,
  onForegroundMessage: (msg: FcmForegroundMessage) => void,
): Promise<{ status: 'registered' | 'unsupported' | 'permission_denied' | 'missing_vapid'; token?: string }> {
  try {
    if (isCapacitorNative()) {
      return await registerNativePushForUser(uid, onForegroundMessage);
    }

    const supported = await isSupported();
    if (!supported || typeof window === 'undefined' || !('Notification' in window)) {
      return { status: 'unsupported' };
    }

    const messaging = getMessaging(app);
    onMessage(messaging, (payload: MessagePayload) => {
      const title = payload.notification?.title || 'BCKV Smart Mess Alert';
      const body = payload.notification?.body || 'You have a new mess notification.';
      onForegroundMessage({ title, body });
    });

    if (Notification.permission === 'denied') {
      return { status: 'permission_denied' };
    }

    if (!FCM_VAPID_KEY) {
      return { status: 'missing_vapid' };
    }

    if (Notification.permission === 'default') {
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') {
        return { status: 'permission_denied' };
      }
    }

    const registration = await navigator.serviceWorker.register('/firebase-messaging-sw.js');
    const token = await getToken(messaging, {
      vapidKey: FCM_VAPID_KEY,
      serviceWorkerRegistration: registration,
    });

    if (token) {
      await setDoc(
        doc(db, 'users', uid, 'private', 'info'),
        {
          uid,
          fcmToken: token,
          updatedAt: serverTimestamp(),
        },
        { merge: true },
      );
      return { status: 'registered', token };
    }
    return { status: 'unsupported' };
  } catch (err) {
    console.warn('FCM registration skipped:', err instanceof Error ? err.message : String(err));
    return { status: 'unsupported' };
  }
}
