# Verified user-name backfill

This operation is for a reviewed maintenance window. It has not been run against retained application accounts. Obtain verified first, middle, and last names from the account-data owner; do not infer names from email addresses or introduce placeholders.

## Migration stages

`AddUserManagement1794339387104` adds nullable names and checks that enforce new writes. `RequireUserNames1794614400000` refuses finalization if any retained account, including a soft-deleted account, has missing/blank names, then validates checks and sets all three columns `NOT NULL`.

For an installation where the nullable migration is already applied, run the maintenance commands below before applying the final migration.

If upgrading directly from an older installation, stage the nullable migration first. TypeORM's default single transaction would otherwise roll it back when finalization detects legacy rows. One supported staged sequence is `npm run typeorm -- migration:run -d src/database/data-source.ts --transaction each`: earlier migrations commit individually, and finalization is expected to fail until backfill is complete. Inspect `npm run migration:show`; verify the nullable migration is applied and the final migration remains pending before proceeding. Do not treat that expected failure as a completed rollout. Alternatively deliver the final migration in the later, separately coordinated release.

Do not start the new application against an incompatible schema. Use reviewed database credentials and environment settings. Never include connection strings or the verified mapping in Git, CI artifacts, or shared logs.

## Preflight and dry run

`npm run users:names` prints only the count of accounts with invalid names. It includes soft-deleted accounts and does not print names or email addresses.

Prepare a private JSON array outside the repository. Each entry has:

```json
{
  "userId": 123,
  "expectedUpdatedAt": "2026-01-01T00:00:00.000Z",
  "firstName": "Verified given name",
  "middleName": "Verified middle name",
  "lastName": "Verified family name"
}
```

The example is a schema illustration, not data to apply. Obtain the actual version from the reviewed account record, including retained/deleted records through a deliberate maintenance query. Use UTF-8, 1–80 characters per normalized name, unique positive integer IDs, and at most 1000 entries per batch.

Run `npm run users:names -- --file /secure/verified-user-names.json` to validate versions and report the number of prospective changes without writing names. Coordinate the operation with normal user-management writes.

## Apply and finalize

1. After reviewing the dry run, use `npm run users:names -- --file /secure/verified-user-names.json --apply`.
2. Each batch locks users in ID order and writes all three names together. Unknown IDs or changed versions abort the entire batch. Reapplying identical verified names is a no-op even after its original version changed through this operation.
3. Run `npm run users:names` again; `invalidBefore` must be zero before finalization. Repeat reviewed bounded batches as necessary.
4. Apply `npm run migration:run` and inspect `npm run migration:show`.
5. Verify the final schema and account behavior without retaining sensitive input in logs. The migration needs table locks for validation/DDL; assess timing on representative data and schedule accordingly.

The final migration does not invent data. Reverting it relaxes `NOT NULL` metadata and preserves names; existing nonblank checks remain. A schema rollback is not a request to undo verified personal data.

## Verification

`src/users/verified-user-names.spec.ts` validates input. The user-administration integration suite covers dry run, stale-batch rollback, repeatability, and retained deleted accounts. `test/migration/user-names.migration-spec.ts` creates a legacy retained row before names exist, proves finalization fails, applies synthetic verified names, and checks apply/revert/reapply and preservation.

Synthetic test success proves the mechanism. The account-data owner must still approve the retained-data mapping and the operator must record the actual deployment result.
