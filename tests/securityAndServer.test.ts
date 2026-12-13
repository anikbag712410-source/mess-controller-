import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = process.cwd();

describe('Firestore Security Rules, Schema Parity & Server Hardening', () => {
  const rulesText = fs.readFileSync(path.join(ROOT, 'firestore.rules'), 'utf8');
  const blueprint = JSON.parse(
    fs.readFileSync(path.join(ROOT, 'firebase-blueprint.json'), 'utf8'),
  ) as {
    entities: Record<string, unknown>;
    firestore: Record<string, unknown>;
  };

  it('enforces default-deny, email verification, and forbids permissive wildcards', () => {
    expect(rulesText).toContain('match /{document=**} {\n      allow read, write: if false;');
    expect(rulesText).toContain('request.auth.token.email_verified == true');
    expect(rulesText).not.toMatch(/allow\s+(read|write|get|list|create|update|delete)\s*:\s*if\s+true/);
  });

  it('enforces server-time IST meal cutoffs (10:30 PM Lunch / 4:00 PM Dinner) and blocks self-fining', () => {
    expect(rulesText).toContain("duration.value(330, 'm')");
    expect(rulesText).toContain('istNow().hours() < 22 || (istNow().hours() == 22 && istNow().minutes() < 30)');
    expect(rulesText).toContain('istNow().hours() < 16');
    expect(rulesText).toContain('incoming().studentUid != request.auth.uid');
    expect(rulesText).toContain("incoming().approvalStatus == 'pending_approval'");
    expect(rulesText).toContain('isSecretary()');
  });

  it('isolates PII in users/{uid}/private/info and keeps audit_logs & fine_payments immutable', () => {
    expect(rulesText).toContain('match /private/info');
    expect(rulesText).toMatch(/match \/audit_logs\/\{logId\}[\s\S]*allow update, delete: if false;/);
    expect(rulesText).toMatch(/match \/fine_payments\/\{paymentId\}[\s\S]*allow update, delete: if false;/);
    expect(rulesText).toMatch(/match \/users\/\{uid\}[\s\S]*incoming\(\)\.role == existing\(\)\.role/);
  });

  it('keeps firebase-blueprint.json synchronized across all institutional collections', () => {
    const expectedPaths = [
      '/users/{uid}',
      '/users/{uid}/private/info',
      '/students/{studentId}',
      '/managers/{managerId}',
      '/secretary/{secretaryId}',
      '/meal_records/{recordId}',
      '/fine_records/{fineId}',
      '/fine_payments/{paymentId}',
      '/manager_rotation/{rotationId}',
      '/announcements/{announcementId}',
      '/notifications/{notificationId}',
      '/system_settings/{settingId}',
      '/audit_logs/{logId}',
      '/menus/{dateStr}',
    ];
    for (const colPath of expectedPaths) {
      expect(blueprint.firestore).toHaveProperty(colPath);
    }
  });

  it('has valid Capacitor, PWA icons, and Android APK manifest/gradle configuration', () => {
    const capConfig = fs.readFileSync(path.join(ROOT, 'capacitor.config.json'), 'utf8');
    expect(capConfig).toContain('"appId": "in.edu.bckv.smartmess"');
    expect(capConfig).toContain('"webDir": "dist"');
    expect(fs.existsSync(path.join(ROOT, 'public/firebase-messaging-sw.js'))).toBe(true);
    expect(fs.existsSync(path.join(ROOT, 'firebase-applet-config.json'))).toBe(true);

    // PWA & Apple touch icons
    for (const icon of [
      'public/icon.svg',
      'public/pwa-192x192.png',
      'public/pwa-512x512.png',
      'public/pwa-maskable-512x512.png',
      'public/apple-touch-icon.png',
    ]) {
      expect(fs.existsSync(path.join(ROOT, icon)), `Missing ${icon}`).toBe(true);
    }

    // Generated Android APK project
    const gradle = fs.readFileSync(path.join(ROOT, 'android/app/build.gradle'), 'utf8');
    expect(gradle).toContain('applicationId "in.edu.bckv.smartmess"');
    expect(gradle).toContain('signingConfigs');

    const manifest = fs.readFileSync(
      path.join(ROOT, 'android/app/src/main/AndroidManifest.xml'),
      'utf8',
    );
    expect(manifest).toContain('android:usesCleartextTraffic="false"');
    expect(manifest).toContain('android.permission.INTERNET');
    expect(manifest).toContain('android.permission.ACCESS_NETWORK_STATE');
    expect(manifest).toContain('android.permission.POST_NOTIFICATIONS');
    expect(
      fs.existsSync(path.join(ROOT, 'android/app/src/main/res/mipmap-xxxhdpi/ic_launcher.png')),
    ).toBe(true);
    expect(
      fs.existsSync(path.join(ROOT, 'android/app/src/main/res/drawable/splash.png')),
    ).toBe(true);
  });

  it('does not leave silent empty catch blocks in application source files', () => {
    const filesToCheck: string[] = [];
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          walk(full);
        } else if (/\.(ts|tsx)$/.test(entry.name)) {
          filesToCheck.push(full);
        }
      }
    };
    walk(path.join(ROOT, 'src'));
    filesToCheck.push(path.join(ROOT, 'server.ts'));

    for (const file of filesToCheck) {
      const content = fs.readFileSync(file, 'utf8');
      expect(content, `Empty catch block found in ${path.relative(ROOT, file)}`).not.toMatch(
        /catch\s*(\([^)]*\))?\s*\{\s*\}/,
      );
      expect(content, `Silent null catch found in ${path.relative(ROOT, file)}`).not.toContain(
        '.catch(() => null)',
      );
    }
  });
});
