# Contributing

These conventions apply to all changes in this repository. Prefer small, focused changes that preserve unrelated work already present in the working tree.

## Development workflow

1. Use the Node.js version in `.nvmrc` (`nvm use`) and install dependencies from the lockfile with `npm ci` when starting from a clean checkout.
2. Keep behavior inside the relevant feature module and make module boundaries explicit.
3. Run the narrowest useful test while developing, then run the required verification commands before handing off or committing the change.
4. When an HTTP contract changes, update its Swagger decorators and regenerate the committed OpenAPI document.
5. When persistence changes, update the entity and add a migration; never rely on schema synchronization.

Do not commit generated build output, coverage output, local environment files, credentials, GeoIP databases, or focused/skipped tests. Use Conventional Commits for commit messages.

## NestJS structure

- Prefer standard NestJS modules, controllers, providers, guards, interceptors, pipes, and dependency injection.
- Keep feature modules at the `src` level. Use purpose-specific directories such as `controller`, `service`, `dto`, `entity`, `repository`, `provider`, and `store` within a feature when they improve navigation.
- Keep controllers thin. They translate the HTTP contract, call application services, and translate the result back to HTTP.
- Keep business decisions in services and persistence decisions in repositories, not in controllers.
- Use explicit route access metadata. Public routes use `@Public()`; authenticated routes use `@Can(...)`; routes that require a recent or stronger authentication method use the applicable authentication policy.

## Unit-test file naming

- Give every tested class its own colocated test file named exactly after the implementation file: `<file-name>.spec.ts`.
- For example, `authentication.controller.ts` is tested by `authentication.controller.spec.ts`, and the top-level suite is `describe('AuthenticationController', ...)`.
- Do not group unrelated classes into catch-all files such as `controllers.spec.ts`, `services.spec.ts`, or `repositories.spec.ts`.
- Keep each test focused on one behavior. Separate success, validation, authorization, and failure paths when they represent distinct behavior.
- Keep cross-component HTTP tests in `test/e2e`, database integration tests in `test/integration`, and migration tests in `test/migration`; those suites do not need to be colocated with one class.

## Persistence and repositories

- Simple single-entity CRUD may use an injected TypeORM `Repository<Entity>` or the transaction's `EntityManager` directly.
- Name injected TypeORM repository fields with a singular entity-oriented name and a `Repository` suffix, such as `userRepository` or `authenticatorRepository`. This distinguishes ORM repositories from domain services, stores, and custom repository classes.
- Put decision-bearing persistence operations behind a named repository method. This includes queries with joins, locking, ordering, paging, raw SQL, state-transition conditions, or rules that must remain atomic with a write.
- Name repository methods after the domain decision they perform, not the TypeORM primitive they happen to call.
- Keep raw result rows and SQL details inside the repository. Return domain/entity-shaped results to the service.
- Custom repositories are ordinary injectable classes by default. Do not extend TypeORM's `Repository` solely because a class is called a repository; extend it only when a narrow, single-entity repository abstraction is genuinely useful and transaction-scoped behavior remains correct.
- Keep stores and external adapters thin. They should delegate database decisions to repositories instead of hiding SQL inside service-like adapters.
- Use the transaction-provided manager or repositories derived from it for every operation inside a transaction. Do not mix transaction-scoped and global repositories.
- Acquire authentication locks in the established order: user, refresh-token family, then login session. A query that obtains a lock must also include the intended lock clause.
- In unit tests, mock named repository operations rather than TypeORM query-builder chains. Exercise SQL, constraints, transactions, and locking against real PostgreSQL in integration tests.

## Database changes

- Keep TypeORM schema synchronization disabled.
- Add a migration for every schema change and inspect its SQL before committing it.
- Authentication tables belong to the `auth` schema.
- Use singular `snake_case` table names. Name primary keys `<table>_id`, and use the referenced primary-key name for foreign-key columns where practical.
- Add meaningful database comments to tables and columns so their purpose and security semantics are visible outside the application code.
- Verify database constraints and transaction behavior with integration tests, and verify migration apply/revert/reapply behavior with the migration suite.

### Soft deletion and retention

- Production application code must never physically delete persisted rows. Every application-owned table must have a nullable `deleted_at timestamptz` column mapped with TypeORM's `@DeleteDateColumn`.
- Delete records by setting `deleted_at` through `softDelete`, `softRemove`, or an equivalent guarded update. Do not use repository `delete`/`remove`, runtime `DELETE FROM`, ORM orphan removal, or `ON DELETE CASCADE` for application data.
- Use `ON DELETE NO ACTION` or `ON DELETE RESTRICT` for foreign keys. Soft-delete every affected row in an aggregate explicitly and atomically; database cascades cannot implement soft deletion.
- Keep domain lifecycle fields separate from deletion. Values such as `revoked_at`, `disabled_at`, `expires_at`, and `used_at` describe business or security state and do not replace `deleted_at`.
- Normal reads, joins, counts, locks, and writes must exclude soft-deleted rows. TypeORM entity queries should use the default `@DeleteDateColumn` scope; raw SQL and unusual query builders must state `deleted_at IS NULL` explicitly. Access to deleted rows requires a deliberately named repository operation and a documented use case.
- Decide uniqueness semantics explicitly. Security identifiers and historical identities remain globally reserved unless a reviewed requirement permits reuse through a partial unique index.
- Soft deletion preserves the row, not necessarily its sensitive payload. Credential material and personal data must still be irreversibly cleared or anonymized when their security or retention policy requires it.
- Physical deletion is permitted only in migration rollback code and disposable test-database reset helpers. Production cleanup and retention jobs are not exceptions.

### Categorical database types

- Use a native PostgreSQL enum for a small, closed, append-mostly category. Keep its values in a feature-owned immutable TypeScript tuple and derive the union type from that tuple.
- Use a reference table when values have metadata, relationships, configurable availability, or an administrator-managed lifecycle.
- Use `CHECK` constraints for relationships between columns, canonical array shapes, and validation that is not simple membership.
- Keep open-ended, externally supplied, or frequently changing values as strings with appropriate length or format validation.
- Adding, renaming, or removing an enum value requires a reviewed migration plus matching TypeScript, tests, documentation, and OpenAPI updates. Never repurpose an existing value with a different meaning.
- Prefer adding enum values. Removing or substantially changing one requires an explicit data-mapping migration and may require replacing the enum type.

## HTTP security and OpenAPI

- Authentication credentials remain in host-only, Secure, HttpOnly cookies. Do not return access or refresh credentials in response JSON or accept bearer tokens unless the architecture is deliberately changed and documented.
- Preserve the configured CORS allowlist, credentialed requests, CSRF protection, validation pipe, and baseline security headers when changing bootstrap or HTTP behavior.
- Do not log passwords, one-time codes, refresh tokens, cookie values, MFA secrets, or encryption keys.
- Describe every public controller contract with Swagger decorators. After a contract change, run `npm run openapi:generate` and include the generated document in the change.
- Use `npm run openapi:check` to detect an out-of-date generated contract.

## Configuration management

- Treat environment variables as untrusted process-boundary input. Add parsing, defaults, bounds, and sanitized errors to the owning pure feature parser.
- Register application settings as typed named configuration and inject the named token directly. Ordinary services, controllers, guards, and repositories must not inject the global `ConfigService` or read `process.env`.
- Direct `process.env` access is limited to registered configuration factories, the OpenTelemetry preload boundary, the TypeORM CLI data source, and one-shot script entrypoints that immediately delegate to typed parsers.
- Keep cross-feature and production-only rules in the aggregate environment validator. Do not spread undeclared environment variables into its result.
- Add every supported key to exactly one ownership list and document it in the matching labelled group in `.env.example`; `npm run configuration:check` enforces both ownership and raw-access boundaries.
- Never include secret values, database credentials, tokens, or full sensitive URLs in configuration errors or logs.
- Configuration is immutable after startup. Do not introduce runtime reloads or file watchers without a separate reviewed design.

## Test responsibilities

- `npm run test:unit` covers isolated application behavior with mocked collaborators.
- `npm run test:integration` covers repositories, constraints, transactions, concurrency, and PostgreSQL-specific behavior using an isolated database.
- `npm run test:e2e` covers the application through its HTTP boundary using an isolated database.
- `npm run test:migration` covers migration apply, revert, reapply, schema structure, and database comments.
- `npm run test:contract` checks the generated OpenAPI contract.
- Do not add `.only`, `.skip`, or skipped suites. Do not exclude meaningful application code merely to satisfy a coverage threshold.

## Required verification

Run these commands before handing off a change:

```bash
npm run format
npm run check
npm run security:check
```

`npm run check` covers formatting, linting, type checking, tests, OpenAPI validation, and the production build. `npm run security:check` covers production-license policy and the dependency audit. CI additionally runs a Trivy filesystem vulnerability and misconfiguration scan. Docker must be available for the PostgreSQL-backed suites. If an environment prevents part of the gate from running, report exactly what ran and what remains unverified.
