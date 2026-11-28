# Firestore Security Specification (The Ripple Effect)

## 1. Data Invariants
1. **Master Gate & Bootstrapped Admin**: Only the verified bootstrapped owner (`uxui688@gmail.com` with `email_verified == true`) or users with a document in `/admins/{uid}` have admin privileges. No user can self-assign `role: "admin"` or write to `/admins/{uid}`.
2. **PII Isolation**: `/users/{userId}` and `/access_requests/{requestId}` contain email addresses and personal profiles. Only the owning user (`userId == request.auth.uid` / `requesterUid == request.auth.uid`) or an admin may read them.
3. **Strict Schema & No Shadow Fields**: Every collection enforces `keys().hasAll(...)` and `keys().hasOnly(...)`, strict field types, string `.size()` limits, bounded arrays, and regex-validated IDs (`^[a-zA-Z0-9_\-]+$`).
4. **Temporal & Immutability Integrity**: All `createdAt` and `updatedAt` timestamps on Firestore writes are validated against `request.time`. Immutable identity fields (`uid`, `requesterUid`, `ownerId`, `decisionId`, `createdAt`) cannot be altered on update.
5. **Terminal State Locking**: Once an `access_requests/{requestId}` is `approved` or `rejected`, non-admins cannot mutate it. Once a `decisions/{decisionId}` is `reversed`, only an admin can modify it.
6. **Admin-Only Vault**: `/admin_integrations/{keyId}` and `/admins/{uid}` are readable and writable exclusively by admins.
7. **Append-Only Audit Logs**: `/audit_logs/{logId}` allows verified active workspace members to create logs tied strictly to their own `actorUid == request.auth.uid`, and forbids updates/deletes except admin cleanup.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Self-Admin Escalation on User Create**: Non-admin creates `/users/{uid}` with `role: "admin"` -> DENIED.
2. **Self-Role Escalation on User Update**: Member updates `/users/{uid}` changing `role: "member"` to `role: "admin"` -> DENIED.
3. **Admin Marker Spoofing**: Non-admin creates `/admins/{uid}` -> DENIED.
4. **PII Cross-Read**: Member A attempts `get` on `/users/{memberB}` -> DENIED.
5. **Shadow Field Injection**: User writes `isSuperAdmin: true` into `/access_requests/{uid}` -> DENIED via `hasOnly`.
6. **Spoofed Requester UID**: User A creates `/access_requests/{reqId}` with `requesterUid: userB` -> DENIED.
7. **Unverified Email Spoof**: User with `email: "uxui688@gmail.com"` and `email_verified: false` reads `/admin_integrations/{keyId}` -> DENIED.
8. **ID Poisoning**: Write to `/decisions/<200-char-invalid-id>` with special characters -> DENIED via `isValidId`.
9. **Resource Exhaustion (1MB String)**: Write a 50KB string to `Decision.title` -> DENIED via `.size() <= 200`.
10. **Forged Timestamp**: Client sends backdated `createdAt` instead of `serverTimestamp()` (`request.time`) -> DENIED.
11. **Decision Owner Spoofing**: Manager creates `/decisions/{id}` with `ownerId` != `request.auth.uid` -> DENIED.
12. **Audit Log Tampering**: Non-admin attempts `update` or `delete` on `/audit_logs/{logId}` -> DENIED.
