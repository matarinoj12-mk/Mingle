# Security Specification & Dirty Dozen TDD Payloads

## 1. Data Invariants
1. **Identity Integrity**: Every snippet created in `/snippets/{snippetId}` must carry `ownerId == request.auth.uid` and require a verified email (`request.auth.token.email_verified == true`).
2. **Slug-Document Synchronization**: `incoming().slug` must match the document ID `{snippetId}` and conform to `^[a-zA-Z0-9_\-]+$` (3–32 chars).
3. **Immutable Ownership & Timestamps**: `ownerId`, `slug`, and `createdAt` cannot change on update; `createdAt` and `updatedAt` must equal `request.time`.
4. **Strict Field Allowlisting**: Extra/ghost fields (e.g., `isAdmin`, `verified`, `email`) are rejected via `hasAll` + `hasOnly` on create and `affectedKeys().hasOnly(...)` on update.
5. **Query & Unlisted Isolation**: `allow list` never permits blanket reads and explicitly enforces `resource.data.visibility == 'public' || (isSignedIn() && resource.data.ownerId == request.auth.uid)`, preventing scraping of `unlisted` or `private` snippets.
6. **PII Isolation**: `UserProfile` documents contain zero email/phone PII and are strictly readable/writable only by `request.auth.uid == userId`.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Unauthenticated Create**: Create `/snippets/abc123` with `request.auth == null`.
2. **Unverified Email Create**: Create `/snippets/abc123` with `email_verified: false`.
3. **Identity Spoofing**: Create `/snippets/abc123` with `ownerId: "victim_uid"` while signed in as `attacker_uid`.
4. **Ghost Field Injection (Shadow Update)**: Create or update `/snippets/abc123` including `{ isAdmin: true }`.
5. **Path Variable Poisoning**: Create `/snippets/../../etc/passwd` or 300-char ID.
6. **Resource Exhaustion (Content > 200KB)**: Create `/snippets/abc123` with `content` length `200001`.
7. **Invalid Language Enum**: Create `/snippets/abc123` with `language: "brainfuck"`.
8. **Timestamp Spoofing**: Create `/snippets/abc123` with `createdAt: "2020-01-01T00:00:00Z"` instead of `request.time`.
9. **Unauthorized Private Read**: Signed-in non-owner attempts `get` on `/snippets/priv123` where `visibility == 'private'`.
10. **Unlisted List Scraping**: Unauthenticated or non-owner runs `list` query on `/snippets` without `visibility == 'public'` or `ownerId == uid`.
11. **Immutable Field Mutation**: Owner updates `/snippets/abc123` attempting to mutate `ownerId` or `createdAt`.
12. **Cross-User Profile Read/Write**: Signed-in user `attacker` attempts `get` or `set` on `/users/victim`.
