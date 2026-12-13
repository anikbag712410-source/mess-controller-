# SMART MESS CONTROLLER — BCKV Burdwan

Role-based hostel mess management system built with React, TypeScript, Tailwind CSS, Express, Firebase Authentication, Cloud Firestore, Firebase Cloud Functions v2, Firebase Cloud Messaging, and Capacitor Android/iOS support.

## Architecture & Key Modules
- **Frontend Config**: Public modular Firebase SDK configuration is isolated in `src/config/firebaseConfig.ts` (reads `firebase-applet-config.json`, zero service-account secrets in client code).
- **Authentication & RBAC**: Supports Student, Mess Manager, and Mess Secretary portals (`src/components/LoginScreen.tsx`, `src/App.tsx`) with Firestore Security Rules (`firestore.rules`) verifying `users/{uid}` role claims and bootstrap Secretary authority.
- **IST Cutoff Enforcement**:
  - **Lunch**: Toggle ON/OFF before **10:30 PM IST** on the previous day.
  - **Dinner**: Toggle ON/OFF before **04:00 PM IST** on the same day.
  - Enforced via Express `/api/ist-status`, server-side `request.time` IST arithmetic in `firestore.rules`, and deployable Cloud Functions (`functions/src/index.ts`).
  - Only the Mess Secretary can perform post-cutoff meal overrides (`secretaryOverrideMealInFirestore`), permanently logged in `audit_logs`.
- **11 Firestore Collections**: `students`, `managers`, `secretary`, `meal_records`, `fine_records`, `fine_payments`, `manager_rotation`, `announcements`, `notifications`, `system_settings`, and `audit_logs` (plus `users`, `users/{uid}/private/info`, and `menus`).
- **Four-Manager Monthly Rotation**: Secretary manages 2 male + 2 female managers per month and rotates to the next month while preserving historical records.
- **Fine & Payment Ledger**: Managers submit fines across 4 categories (`Late meal cancellation`, `Food wastage`, `Mess rule violations`, `Other violations`); only the Secretary can approve, reject, modify, or waive fines; partial and full payments are logged permanently in `fine_payments`.

## Setup & Verification Commands
1. **Install frontend dependencies & verify build/lint/rules**:
   ```bash
   npm install
   npm run lint
   npx eslint firestore.rules
   npm run build
   ```
2. **Run local dev server (Express + Vite on port 3000)**:
   ```bash
   npm run dev
   ```
3. **Production start**:
   ```bash
   NODE_ENV=production npm start
   ```

## External Firebase Console & CLI Steps
1. **Enable Email/Password Authentication** (optional alongside Google Sign-In):
   - In Firebase Console → **Authentication → Sign-in method**, enable **Email/Password**.
   - Portal IDs map to `portalid@mess.bckv.edu.in` (e.g., `bckv-ag-23041@mess.bckv.edu.in`, `mgr-b1-dec26@mess.bckv.edu.in`, `sec-bckv-01@mess.bckv.edu.in`). Create those accounts in Firebase Authentication and mark email verified, or sign in via **Continue with Google (Firebase Auth)**.
2. **Enable Web Push Notifications (FCM)**:
   - Generate a Web Push certificate key pair in Firebase Console → **Project Settings → Cloud Messaging → Web configuration** and set `VITE_FIREBASE_VAPID_KEY` in `.env`.
   - Ensure `public/firebase-messaging-sw.js` matches your `firebase-applet-config.json` project settings if switching projects.
3. **Deploy Firestore Rules, Indexes & Cloud Functions**:
   - Cloud Functions v2 (`functions/src/index.ts`) require Firebase CLI and a project on the Blaze plan:
   ```bash
   cd functions && npm install && cd ..
   firebase deploy --only firestore:rules,firestore:indexes,functions
   ```

## Android APK & Mobile Install
The native Capacitor Android project is pre-generated under `android/` (`applicationId: "in.edu.bckv.smartmess"`).

### Option A — Build Installable `.apk` Locally (Android Studio / Gradle)
Requirements on your build machine: **JDK 21** + **Android SDK / Android Studio**.
1. *(Optional for native FCM push)* Download `google-services.json` for `in.edu.bckv.smartmess` from Firebase Console and place it in `android/app/google-services.json`.
2. Sync the latest production bundle and build an installable signed APK:
   ```bash
   npm run apk:debug     # android/app/build/outputs/apk/debug/app-debug.apk
   npm run apk:release   # android/app/build/outputs/apk/release/app-release.apk (uses keystore.properties if present, else debug-signed)
   ```
   Install on a connected phone via `adb install -r android/app/build/outputs/apk/debug/app-debug.apk` or copy the `.apk` to your phone.
3. Or open in Android Studio to generate a signed release APK / App Bundle:
   ```bash
   npm run cap:sync
   npm run cap:open:android
   ```
   In Android Studio: **Build → Build Bundle(s) / APK(s) → Build APK(s)** (or **Generate Signed Bundle / APK**).

### Option B — Direct Mobile Install (Android Chrome / iOS Safari)
Open the hosted URL on Android Chrome and tap **Install Smart Mess App** (or Chrome menu → **Install app**) to install immediately on Android without sideloading an APK.

