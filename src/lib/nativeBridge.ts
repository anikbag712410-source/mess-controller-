import { App as CapacitorApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { PushNotifications } from '@capacitor/push-notifications';
import { StatusBar, Style } from '@capacitor/status-bar';
import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { db } from './firebase.ts';

const DEFAULT_APK_API_BASE = 'https://ais-pre-5xgeaq6nynk4rdpq2o4tav-1036273998532.asia-east1.run.app';

export function isCapacitorNative(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch (err) {
    console.warn('Capacitor platform detection fallback:', err instanceof Error ? err.message : String(err));
    return false;
  }
}

export function getCapacitorPlatform(): 'android' | 'ios' | 'web' {
  try {
    const p = Capacitor.getPlatform();
    if (p === 'android' || p === 'ios') return p;
    return 'web';
  } catch (err) {
    console.warn('Capacitor getPlatform fallback:', err instanceof Error ? err.message : String(err));
    return 'web';
  }
}

export function getApiBaseUrl(): string {
  const configured = import.meta.env.VITE_API_BASE_URL?.trim();
  if (configured) {
    return configured.replace(/\/+$/, '');
  }
  if (isCapacitorNative()) {
    return DEFAULT_APK_API_BASE;
  }
  return '';
}

let shellInitialized = false;

export async function initMobileShell(): Promise<void> {
  if (shellInitialized || !isCapacitorNative()) return;
  shellInitialized = true;

  try {
    await StatusBar.setStyle({ style: Style.Dark });
    if (getCapacitorPlatform() === 'android') {
      await StatusBar.setBackgroundColor({ color: '#000D25' });
    }
  } catch (err) {
    console.warn('StatusBar configuration skipped:', err instanceof Error ? err.message : String(err));
  }

  try {
    await CapacitorApp.addListener('backButton', ({ canGoBack }) => {
      if (canGoBack) {
        window.history.back();
      } else {
        void CapacitorApp.minimizeApp();
      }
    });
  } catch (err) {
    console.warn('Hardware backButton listener skipped:', err instanceof Error ? err.message : String(err));
  }
}

export async function registerNativePushForUser(
  uid: string,
  onForegroundMessage: (msg: { title: string; body: string }) => void,
): Promise<{ status: 'registered' | 'permission_denied' | 'unsupported'; token?: string }> {
  if (!isCapacitorNative()) {
    return { status: 'unsupported' };
  }

  try {
    let perm = await PushNotifications.checkPermissions();
    if (perm.receive === 'prompt') {
      perm = await PushNotifications.requestPermissions();
    }
    if (perm.receive !== 'granted') {
      return { status: 'permission_denied' };
    }

    await PushNotifications.removeAllListeners();

    return await new Promise((resolve) => {
      let settled = false;
      const timer = window.setTimeout(() => {
        if (!settled) {
          settled = true;
          resolve({ status: 'unsupported' });
        }
      }, 8000);

      void PushNotifications.addListener('registration', async (tokenObj) => {
        if (tokenObj.value) {
          try {
            await setDoc(
              doc(db, 'users', uid, 'private', 'info'),
              {
                uid,
                fcmToken: tokenObj.value,
                updatedAt: serverTimestamp(),
              },
              { merge: true },
            );
          } catch (err) {
            console.warn('Native FCM token persist skipped:', err instanceof Error ? err.message : String(err));
          }
          if (!settled) {
            settled = true;
            window.clearTimeout(timer);
            resolve({ status: 'registered', token: tokenObj.value });
          }
        }
      });

      void PushNotifications.addListener('registrationError', (err) => {
        console.warn('Native push registration error:', JSON.stringify(err));
        if (!settled) {
          settled = true;
          window.clearTimeout(timer);
          resolve({ status: 'unsupported' });
        }
      });

      void PushNotifications.addListener('pushNotificationReceived', (notification) => {
        onForegroundMessage({
          title: notification.title || 'BCKV Smart Mess Alert',
          body: notification.body || 'You have a new mess notification.',
        });
      });

      void PushNotifications.register();
    });
  } catch (err) {
    console.warn('Native push setup skipped:', err instanceof Error ? err.message : String(err));
    return { status: 'unsupported' };
  }
}
