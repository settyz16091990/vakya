# Vakya Multi-Tenant Security Specification (Phase 0 & 1)

## 1. Core Data Invariants
1. **Strict Tenant Subtree**: All company operational data lives exclusively under `companies/{companyId}/...`. Only 4 top-level collections exist: `companies`, `userDirectory`, `platform`, and `industryPacks`.
2. **Claim-Bound Identity**: Access to `companies/{companyId}/...` requires `request.auth != null`, `request.auth.token.email_verified == true`, `request.auth.token.companyId == companyId`, and active status in BOTH custom claims and the tenant's user record. Missing or mismatched `companyId` claims deny all access.
3. **Zero Super Admin Data Access**: The Super Admin (`role == 'super_admin'`) may read/manage ONLY the root summary document `companies/{companyId}` (status, plan, modules, limits, counts) and `platform/{docId}`. Every subcollection under `companies/{companyId}/{sub=**}` is strictly denied to the Super Admin.
4. **Module Entitlement Gate**: Access to `companies/{companyId}/<module>/{docId}` (`ats`, `hrms`, `bd`, `crm`, `marketing`) requires `<module>` to be present in the company's `enabledModules` list AND the company status to be `active` or `trial` (expired/suspended companies are blocked/read-only).
5. **Visibility Scope Enforcement**: Records under `tasks`, `documents`, and future modules enforce `own` (`ownerId == uid || assigneeId == uid`), `team` (`teamId == user.teamId`), `department` (`departmentId == user.departmentId`), or `all_company` (`company_admin` or `all_company` scope) directly in Firestore rules for both `get` and `list`.
6. **Vendor Isolation**: Vendors (`role == 'vendor_admin' || role == 'vendor_user'`) belong to one company (`companyId`) and one vendor (`vendorId`) and can read ONLY records explicitly carrying `sharedWithVendorId == request.auth.token.vendorId`.
7. **Sensitive PII Isolation**: Salary, PAN, and Aadhaar fields live in `companies/{companyId}/users/{userId}/sensitive/{docId}` and require `company_admin` or explicit `sensitive.view_salary` / `sensitive.view_id_docs` permission.
8. **Immutable Audit Logs**: `companies/{companyId}/auditLogs/{logId}` is readable ONLY by the Company Admin and cannot be modified or deleted by any client.

## 2. The "Dirty Dozen" Adversarial Payloads (Must All Return PERMISSION_DENIED)
1. **Cross-Tenant Read**: User of Company A (`companyId: "comp_a"`) reading `/companies/comp_b/tasks/task_1`.
2. **Cross-Tenant Write**: Admin of Company A writing `/companies/comp_b/departments/dept_hack`.
3. **Missing Claim Access**: Authenticated verified user with no `companyId` custom claim reading `/companies/comp_a/users/u1`.
4. **Self-Privilege Escalation**: Internal user updating `/companies/comp_a/users/{selfUid}` with `{ role: "company_admin", status: "active" }`.
5. **Shadow Field Injection**: User creating a task under `/companies/comp_a/tasks/t_shadow` with ghost key `isApprovedBySystem: true`.
6. **Unverified Email Spoof**: User with matching `companyId` and `email` but `email_verified: false` attempting read/write.
7. **Super Admin Tenant Spying**: Super Admin attempting to read `/companies/comp_a/users/u1` or `/companies/comp_a/documents/d1` or `/companies/comp_a/tasks/t1`.
8. **Own-Scope Horizontal Leak**: Internal user (`scope: "own"`) reading or listing another colleague's task (`ownerId: "other_uid"`).
9. **Team-Scope Cross-Team Leak**: Team-scope user (`teamId: "team_1"`) reading a record belonging to `teamId: "team_2"`.
10. **Disabled Module Access**: Company Admin of Company A (where `enabledModules: ["ats"]`) attempting to read/write `/companies/comp_a/hrms/rec_1`.
11. **Vendor Unshared Data Leak**: Vendor user (`vendorId: "vend_1"`) attempting to read a company task with `sharedWithVendorId: null` or `sharedWithVendorId: "vend_2"`.
12. **Sensitive PII & Audit Tampering**: Internal user without sensitive permission reading `/companies/comp_a/users/u2/sensitive/hr_1` or deleting `/companies/comp_a/auditLogs/log_1`.

## 3. Verification Test Runners
- Emulator suite: `tests/emulator/isolation.rules.test.ts` (for `@firebase/rules-unit-testing` with `firebase emulators:exec`).
- Deterministic automated evaluator & domain logic suite: `tests/vakya.test.ts` (runnable directly via `npx --yes tsx --test tests/vakya.test.ts`).
