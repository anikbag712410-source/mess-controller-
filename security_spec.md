# Security Specification — SMART MESS CONTROLLER (BCKV Burdwan)

## 1. Data Invariants
1. **Authenticated & Verified Access Only**: Every read and write in Firestore requires `request.auth != null` and `request.auth.token.email_verified == true`.
2. **Role Escalation Prevention**: Users creating their `/users/{uid}` profile cannot self-assign `manager` or `secretary` unless they are the bootstrapped Secretary (`anikbag712410@gmail.com`) or hold a verified role document.
3. **Server-Side IST Cutoff Enforcement**: Meal toggles in `/meal_toggles/{toggleId}` compare the target `dateInt` against `request.time + duration.value(330, 'm')` (IST).
   - Lunch toggle (`lunch` modified): allowed only when `dateInt` is tomorrow in IST and IST time is strictly before `22:30` (10:30 PM), or `dateInt` is further in the future.
   - Dinner toggle (`dinner` modified): allowed only when `dateInt` is today in IST and IST time is strictly before `16:00` (4:00 PM), or `dateInt` is tomorrow or later.
4. **Fine Workflow Integrity**: Managers can only create fines with `status == 'pending_approval'` and `reportedByUid == request.auth.uid`. Only the Secretary can transition fines to `pending_payment` (approved) or `waived`. Students can only settle their own `pending_payment` fine to `paid` with a `paymentRef`.
5. **PII Isolation**: Email addresses live solely in `/users/{uid}/private/info`, readable only by the owner or Secretary.
6. **Immutable Audit Fields**: `createdAt`, `studentUid`, `reportedByUid`, and `authorUid` cannot be altered on updates.

## 2. The "Dirty Dozen" Attack Payloads (Must Return PERMISSION_DENIED)
1. **Unauthenticated Read**: `get /meal_toggles/uid1_20261214` with `auth == null`.
2. **Self-Escalation to Secretary**: Student creates `/users/uid1` with `{ role: 'secretary' }`.
3. **Shadow Field Injection**: Student creates `/meal_toggles/uid1_20261214` with extra key `isAdminOverride: true`.
4. **Late Dinner Toggle After 4:00 PM IST**: Student updates `dinner: false` for today's `dateInt` when `request.time` is `16:05 IST`.
5. **Late Lunch Toggle After 10:30 PM IST**: Student updates `lunch: false` for tomorrow's `dateInt` when `request.time` is `22:35 IST`.
6. **Identity Spoofing on Meal Toggle**: Student A updates `/meal_toggles/studentB_20261214`.
7. **Client Timestamp Forgery**: Creating a fine or meal toggle with `createdAt != request.time`.
8. **Manager Approving Own Fine**: Manager updates `/fines/fine1` setting `status: 'pending_payment'` or `'waived'`.
9. **Student Self-Waiving Fine**: Student updates `/fines/fine1` setting `status: 'waived'`.
10. **PII Scraping**: Student A reads `/users/studentB/private/info`.
11. **Oversized ID Poisoning**: Creating `/fines/{1500_char_id}`.
12. **Blanket List Query Scraping**: Student tries to `list /fines` without scoping or reading another student's fine documents.
