# Global audit journal

The first delivery records the eight user-management account actions in `audit.event`. Actions are defined in `src/users/audit/user-audit.definitions.ts`; their exact versioned details are validated by `AuditEventRegistry`. Add future feature definitions through `AuditModule.register` at application composition. Action strings have a database length bound, without a database vocabulary enum or regexp.

`AuditWriter.append(event, context, manager)` requires the business transaction's active manager. Build human context through `AuditContextFactory.fromUser` using the authenticated principal and the server request ID. The input event cannot replace actor/session/request fields. Worker/service constructors have distinct identity namespaces; each event definition explicitly chooses its permitted actor kinds. Ordinary human context binds the effective user to the actual actor. During impersonation it retains the initiating administrator, effective user, original login session, and impersonation correlation reference separately.

Use only registered action/version payloads. Passwords, hashes, credentials, MFA secrets, codes and full entities never belong in details. Validation and database failures propagate to the business transaction. Do not replace the writer with an after-commit listener or a fire-and-forget log call.

The administrator's user timeline combines user-resource journal facts with session observations. Impersonation facts also appear in the initiating administrator's profile: both views project the same event IDs, without duplicate journal rows. Automatic termination uses a system actor and retains the initiating administrator in the allowlisted details. It has authorized profile-scoped reads, millisecond cursor precision, and source-aware UUID/integer identifiers. It is not a public unscoped audit-search endpoint.

## Administrator impersonation

`POST /auth/impersonation` accepts only `targetUserId`. The existing administrator login must have MFA; no entry reason or extra TOTP is requested. The target must be an active regular user with a permanent password. Self, administrator targets and nesting are refused. The mode is bound to the original login session and lasts at most 15 minutes. Credentials are preserved and never returned to JavaScript; refresh does not extend the mode.

`DELETE /auth/impersonation` explicitly returns to the administrator's own identity. A full `/auth/sign-out` ends the mode and revokes the actual administrator session, preserving the target's login sessions. Expiry, role/security-version changes, blocking, deletion and original-session revocation terminate access. A 30-second cleanup sweep records automatic terminal events even without further browser traffic; a request revalidates eligibility immediately. An expired/revoked context remains pending explicit return and never silently restores administrator authority.

Routes are denied during impersonation unless explicitly opted in. Current allowed operations are identity lookup, exit, refresh, full sign-out and the existing read of the effective user's sessions. Password/MFA changes, session revocation and user administration remain blocked. The session read and its `session.listed` fact use one transaction. Future business routes must explicitly opt in, use effective-user permissions, and write their ordinary feature-owned action with the trusted context and business manager. Identity polling is infrastructure traffic, not a business-action event.

`impersonation.started`, `impersonation.ended`, `impersonation.expired` and `impersonation.revoked` live in the same global journal. End details distinguish manual return from full sign-out. The browser sends `X-Impersonation-Context` while acting as another user; it is a consistency assertion, never authentication or a way to select a mode. A mismatch receives 409 and must not be retried as another identity. Authentication always obtains the actual mode from the server-side login-session binding.

`GrantRuntimePermissions1794960000000` automatically grants access to `auth.impersonation_session` and its enum along with the other auth objects. Journal UPDATE/DELETE/TRUNCATE remain forbidden. A successful normal migration run completes both schema setup and object grants.

## Database identity and rollout

Use PostgreSQL 18 for the journal's database-generated UUIDv7 IDs. Run migrations through a database identity separate from the API runtime identity. Supply the appropriate connection as `DATABASE_URL` to each process; do not give migration credentials to the API. Synchronization remains disabled.

The new migration replaces `auth.user_administration_event` and its enum directly. It does not copy their old history. Deploy the backend and frontend consuming the new activity contract together. No old event/source/cursor compatibility is provided. A migration revert may discard newly recorded facts and is not a safe automatic production rollback; use reviewed forward fixes after cutover. Apply/revert/reapply tests use disposable databases only.

The standard migration chain manages auth and audit access through the stable `flcapital_runtime` permission role. Infrastructure provisions the database login/password and role membership; the migration can create a missing NOLOGIN permission role for a fresh local/test database. It never invents deployment credentials or changes an existing login password. Run the ordinary migration command: no post-migration grant command is required, including on a fresh database.

The migration grants auth SELECT/INSERT/UPDATE, auth sequence USAGE/SELECT and audit SELECT/INSERT, including safe defaults for future objects created by the same migration owner. It refuses superuser/role-creator/database-creator/replication/RLS-bypass identities, application ownership or owner membership, and inherited forbidden object/default privileges. An unsafe setup aborts and rolls back the grant migration. Its rollback revokes grants/defaults but preserves the cluster-wide role, logins and application data.

Only during an emergency ACL repair, such as restoring a reviewed backup with `--no-acl`, the operator may use the repair playbook documented in the infra runbook. Its journal-only helper is:

```bash
psql "$DATABASE_URL" -v runtime_role=flcapital_runtime -f scripts/grant-audit-runtime.sql
```

Here `DATABASE_URL` belongs to the migration/ownership process and `flcapital_runtime` is the already provisioned runtime role. Keep credentials outside Git and logs. This emergency script refuses superusers, role/database creators, replication identities, journal-owner membership, and inherited audit mutation privileges. It does not provision passwords or change the application's other table grants. It is not a normal deployment step.

The migration installs guards against UPDATE, DELETE and TRUNCATE, including ordinary owner DML. A privileged owner can disable a trigger, so the runtime must not own the journal or be able to assume its owner's role. A same-identity local setup has mutation guards but does not prove production privilege separation. Integration/migration tests exercise a distinct non-owner role; actual deployment identities must be checked by the operator.

`deleted_at` is reserved for controlled retention. This delivery adds no runtime retention/scrubbing writer or bypass flag. Any such operation needs a narrowly privileged design and its own audit evidence. Do not turn off journal guards in application code. The only cleanup helper that disables a guard is for disposable test databases, inside one transaction.

## Verification and later coverage

Unit tests cover registry, payloads, trusted context, redaction, cursors and writer failures. PostgreSQL tests cover atomic commits, actual insertion failure rollback, non-owner permissions, immutable storage, constraints, direct replacement, schema drift and migration replay. Real browser E2E exercises actual account changes and timeline attribution with isolated PostgreSQL and generated credentials.

Broader auth self-service and customer/business events, an investigation UI, retention execution, and independent archival remain separately tracked deliveries. A shared table does not mean every action in the application is already covered.
