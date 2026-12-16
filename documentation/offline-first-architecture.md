# Kasora Offline-First Architecture

**Status:** Product and architecture decision — proposed implementation plan  
**Date:** 2026-12-16  
**Scope:** Kasora Web (limited offline support) and Kasora Desktop (richer offline support)

## Product decision

Kasora must remain useful during temporary internet outages. Web and Desktop share one backend, tenant model, authorization policy, data contract, and synchronization rules. The server remains the authoritative source of truth.

- **Web:** limited offline access using a Service Worker and IndexedDB. Offline availability is best-effort because browsers may evict local data or clear site storage.
- **Desktop:** richer offline access using the locally packaged frontend and an encrypted local data store.
- **Both:** offline changes are pending until the server accepts them. The UI must never imply that a queued change has been committed.

This document is an architecture decision and phased plan; it does not claim that offline functionality has already been implemented.

## 1. Offline capability boundaries

| Capability | Web | Desktop |
|---|---|---|
| Open the application shell offline after first successful load | Yes | Yes |
| Read previously synchronized, permitted data | Limited, user-visible cache policy | Yes, within local retention policy |
| Read explicitly downloaded knowledge documents | Yes | Yes |
| Create and edit local drafts | Yes | Yes |
| Queue supported low-risk changes | Limited | Yes |
| Background synchronization | Browser-dependent; retry when app is active | While application is running |
| Live AI, telephone, SMS and cloud integrations | Online only | Online only |
| Final authorization and business transactions | Server required | Server required |

The first release should prioritize application shell, cached read-only views, knowledge documents and drafts. It should not attempt to make live AI or telephony work offline.

## 2. Shared architecture

Create a shared offline contract used by both clients:

1. **Cache policy:** explicitly define each resource that may be cached, its maximum age, sensitivity, and whether offline access is permitted.
2. **Mutation policy:** classify operations as draft-only, queueable after reconnection, approval-required, or online-only.
3. **Outbox:** represent queued mutations with a unique operation ID, tenant ID, actor/session context, entity ID, operation type, schema version, creation time and payload.
4. **Idempotency:** the server must recognize repeated operation IDs so retries cannot create duplicate effects.
5. **Conflict handling:** use entity versions or ETags. Never silently apply last-write-wins to important business records. Return conflicts for explicit resolution.
6. **Synchronization:** pull authorized server changes and submit queued operations in bounded batches. The server re-checks session, tenant membership, permissions, validation and approval requirements at sync time.
7. **Status visibility:** show last successful sync, pending count, failures and conflicts. Distinguish local draft, queued, accepted and rejected states.

The web and desktop clients must use the same API schemas and server-side business rules. Do not create a second offline-only authorization system.

## 3. Web implementation

- Register a versioned Service Worker from the application origin.
- Cache versioned static assets and only the minimum generic navigation shell required to reopen the application. Do not cache authenticated API responses, account pages containing personal data, or tenant-specific records in Phase 1.
- Use IndexedDB for explicitly permitted cached records, downloaded documents and drafts.
- Avoid caching authenticated API responses indiscriminately. Define resource-specific cache rules and clear sensitive caches on logout, account switch, session revocation or tenant change.
- Do not store session cookies, access tokens, API keys or provider credentials in IndexedDB, localStorage, Cache Storage or the Service Worker.
- Browser storage is not guaranteed to persist. The UI must explain that web offline data can be removed by the browser or user.
- Provide an explicit download action for knowledge documents rather than silently downloading an entire tenant knowledge base.

## 4. Desktop implementation

- Package the Next.js frontend using its **standalone server output**, not static export. The current application has dynamic customer and case detail routes, so static export would require changing route behavior.
- Start the packaged Next.js server as a separate child process, bound only to `127.0.0.1`, using an available local port. The Electron shell waits for the local server to become healthy before loading it and stops the child process when the app exits.
- The local server is only a delivery mechanism for the UI. Backend APIs, authentication, tenant isolation and business data remain server-side; local UI availability does not mean those services are available offline.
- Do not use a fixed public-facing port, bind the local UI server to `0.0.0.0`, or accept arbitrary local URLs. Restrict navigation to the exact generated local origin.
- Keep Electron security controls: context isolation, sandbox, disabled Node integration, strict navigation allowlist, certificate verification and a minimal preload surface. Prefer a narrowly scoped custom application protocol for any bundled local static resources; do not expose broad `file://` access.
- Use an encrypted local database or an appropriately protected local data store; do not treat ordinary browser storage as sufficient protection for sensitive organization records.
- Bind local data to the signed-in user and tenant. Define retention, logout cleanup and remote-revocation behavior.
- Desktop may retain a larger approved cache and offer a richer outbox than Web, but cannot bypass server authorization or approval checks.

## 5. Security, privacy and governance

- Server remains authoritative for identity, tenant isolation, permissions, approvals and final state.
- Offline access is limited to data previously synchronized while the user was authorized.
- Define an explicit offline session policy, maximum offline duration and behavior after session expiry or revocation. Do not invent indefinite access.
- On reconnect, the server revalidates every queued operation against current permissions and business state.
- Never queue or execute payments, external messages, live calls, role changes, credential changes, destructive actions or other sensitive operations for automatic execution. These require online authorization and any configured human approval.
- Keep an audit trail for accepted and rejected synchronization attempts without unnecessarily storing customer content.
- Minimize local customer data, provide administrator-controlled cache policy where appropriate, and support invalidating locally cached tenant data.
- Treat local device compromise and shared-device use as explicit risks.

## 6. Conflict and retry rules

- Each queued operation has a stable idempotency key.
- Retries use bounded backoff and do not change the operation ID.
- The server returns a clear accepted, rejected, needs-approval or conflict result.
- Rejected operations remain visible with a safe explanation; they are not silently discarded.
- Conflicting edits to cases, customers, employee records, permissions or business settings require a refresh and user resolution.
- The client must not claim a record is saved to Kasora's server until the server confirms acceptance.

## 7. Phased delivery

### Phase 0 — Inventory and design
- Inventory existing API endpoints, entities, permissions and frontend data-fetching patterns.
- Mark each resource cacheable, non-cacheable or downloadable.
- Classify every mutation by offline eligibility and risk.
- Specify schema versioning, idempotency, conflict semantics, session policy and tenant cache boundaries.
- Confirm supported browsers and minimum desktop operating systems.

### Phase 1 — Offline application shell
- Build the Next.js frontend in standalone mode and package its server output with the Electron installer.
- Start the packaged frontend on loopback only and verify the desktop shell opens without a deployed website or an externally running frontend server.
- Add a Service Worker and versioned static-asset caching for Web.
- Add online/offline/reconnecting indicators.
- Ensure upgrades and failed asset updates recover safely.

### Phase 2 — Read-only offline access
- Add an allowlisted cache for low-risk dashboard summaries and selected records.
- Add explicit knowledge-document downloads.
- Add cache expiry, logout cleanup and tenant-switch isolation tests.

### Phase 3 — Drafts and synchronization
- Add a shared operation schema and client outbox.
- Start with low-risk drafts and internal notes only.
- Add idempotent server processing, bounded retries, visible sync status and rejection handling.

### Phase 4 — Conflict resolution and wider support
- Add entity versions/ETags and conflict UI.
- Expand eligible operations only after permission, audit and mutation tests exist.
- Add richer desktop caching and controlled retention.

### Phase 5 — Resilience and security validation
Test first launch, repeat launch, airplane mode, network loss during a request, expired session, revoked user, tenant switch, duplicate retries, app/browser restart, cache eviction, corrupted cache, conflicting edits, upgrade rollback and synchronization recovery.

## 8. Acceptance criteria

- The packaged desktop application opens to a useful offline screen without a deployed website.
- After a successful first web load, the web app can reopen its cached shell offline.
- Both clients clearly show offline, pending, syncing, conflict and server-confirmed states.
- No cached data or queued operation can cross tenant boundaries.
- Logout, tenant switch and session revocation trigger the defined cache invalidation behavior.
- Duplicate synchronization requests do not duplicate server-side effects.
- Server-side permissions and approval rules are enforced when queued operations are submitted.
- Sensitive actions cannot be automatically executed from an offline queue.
- Conflicts are visible and never silently overwrite important records.
- Automated tests cover browser storage failures and desktop local-store failures.
- No claim of full offline AI, telephony or cloud integration support is made.

## 9. Explicit non-goals for the initial release

- Running OpenAI or ElevenLabs services without internet.
- Offline telephone calls, SMS delivery or cloud integrations.
- Running an on-device language model.
- Mirroring the entire organization database onto every device.
- Treating offline changes as completed transactions before server confirmation.

## 10. Implementation guardrails

- Keep this work separate from the Monterey compatibility PR.
- Do not merge or deploy automatically.
- Do not add provider credentials or enable paid services.
- Prefer incremental changes with tests and a reviewable pull request per phase.
- Reassess Electron's platform support lifecycle independently; offline architecture does not remove operating-system compatibility requirements.
