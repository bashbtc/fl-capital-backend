\set ON_ERROR_STOP on
-- Emergency ACL repair only, e.g. a reviewed restore performed with --no-acl.
-- Normal deployments use GrantRuntimePermissions1794960000000 automatically.
-- Execute as the migration identity with: psql "$DATABASE_URL" -v runtime_role=ROLE -f scripts/grant-audit-runtime.sql
-- The runtime role must already exist; this script never creates logins or handles passwords.
SELECT NOT (role.rolsuper OR role.rolcreaterole OR role.rolcreatedb OR role.rolreplication)
       AND NOT pg_has_role(role.oid, journal.relowner, 'MEMBER') AS safe_runtime
FROM pg_roles role CROSS JOIN pg_class journal
WHERE role.rolname = :'runtime_role' AND journal.oid = 'audit.event'::regclass
\gset
\if :safe_runtime
BEGIN;
GRANT USAGE ON SCHEMA audit TO :"runtime_role";
GRANT USAGE ON TYPE audit.actor_kind TO :"runtime_role";
GRANT SELECT, INSERT ON audit.event TO :"runtime_role";
REVOKE UPDATE, DELETE, TRUNCATE ON audit.event FROM :"runtime_role";
SELECT NOT has_table_privilege(:'runtime_role', 'audit.event', 'UPDATE')
       AND NOT has_table_privilege(:'runtime_role', 'audit.event', 'DELETE')
       AND NOT has_table_privilege(:'runtime_role', 'audit.event', 'TRUNCATE') AS restricted_runtime
\gset
\if :restricted_runtime
COMMIT;
\else
ROLLBACK;
DO $$ BEGIN RAISE EXCEPTION 'Runtime inherits mutation privileges; correct role membership before granting audit access.'; END; $$;
\endif
\else
DO $$ BEGIN RAISE EXCEPTION 'Runtime must be a nonprivileged identity without membership of the journal owner.'; END; $$;
\endif
