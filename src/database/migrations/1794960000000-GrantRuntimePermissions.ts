import type { MigrationInterface, QueryRunner } from 'typeorm';

export class GrantRuntimePermissions1794960000000 implements MigrationInterface {
  name = 'GrantRuntimePermissions1794960000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
DO $$
DECLARE runtime_identity record;
BEGIN
  -- Infrastructure supplies login/passwords. A fresh local database only needs
  -- this stable NOLOGIN permission role; never invent a deployment password.
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'flcapital_runtime') THEN
    CREATE ROLE flcapital_runtime NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
  END IF;
  SELECT * INTO STRICT runtime_identity FROM pg_roles WHERE rolname = 'flcapital_runtime';
  IF runtime_identity.rolsuper OR runtime_identity.rolcreatedb
     OR runtime_identity.rolcreaterole OR runtime_identity.rolreplication
     OR runtime_identity.rolbypassrls
     OR EXISTS (
       SELECT FROM pg_class object JOIN pg_namespace namespace ON namespace.oid = object.relnamespace
       WHERE namespace.nspname IN ('auth', 'audit')
         AND pg_has_role(runtime_identity.oid, object.relowner, 'MEMBER')
     )
     OR EXISTS (
       SELECT FROM pg_namespace namespace WHERE namespace.nspname IN ('auth', 'audit')
         AND pg_has_role(runtime_identity.oid, namespace.nspowner, 'MEMBER')
     ) THEN
    RAISE EXCEPTION 'Runtime must be a nonprivileged identity without application ownership or owner membership.';
  END IF;
END $$;

REVOKE ALL ON SCHEMA auth, audit FROM flcapital_runtime;
GRANT USAGE ON SCHEMA auth, audit TO flcapital_runtime;
REVOKE ALL ON ALL TABLES IN SCHEMA auth, audit FROM flcapital_runtime;
GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA auth TO flcapital_runtime;
GRANT SELECT, INSERT ON ALL TABLES IN SCHEMA audit TO flcapital_runtime;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA auth FROM flcapital_runtime;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA auth TO flcapital_runtime;
DO $$
DECLARE enum_type record;
BEGIN
  FOR enum_type IN
    SELECT namespace.nspname, type.typname FROM pg_type type
    JOIN pg_namespace namespace ON namespace.oid = type.typnamespace
    WHERE namespace.nspname IN ('auth', 'audit') AND type.typtype = 'e'
  LOOP
    EXECUTE format('GRANT USAGE ON TYPE %I.%I TO flcapital_runtime', enum_type.nspname, enum_type.typname);
  END LOOP;
END $$;

-- Remove broad global defaults before establishing per-schema permissions for
-- objects subsequently created by this migration identity.
ALTER DEFAULT PRIVILEGES REVOKE ALL ON TABLES FROM flcapital_runtime;
ALTER DEFAULT PRIVILEGES REVOKE ALL ON SEQUENCES FROM flcapital_runtime;
ALTER DEFAULT PRIVILEGES IN SCHEMA auth, audit REVOKE ALL ON TABLES FROM flcapital_runtime;
ALTER DEFAULT PRIVILEGES IN SCHEMA auth GRANT SELECT, INSERT, UPDATE ON TABLES TO flcapital_runtime;
ALTER DEFAULT PRIVILEGES IN SCHEMA audit GRANT SELECT, INSERT ON TABLES TO flcapital_runtime;
ALTER DEFAULT PRIVILEGES IN SCHEMA auth REVOKE ALL ON SEQUENCES FROM flcapital_runtime;
ALTER DEFAULT PRIVILEGES IN SCHEMA auth GRANT USAGE, SELECT ON SEQUENCES TO flcapital_runtime;
ALTER DEFAULT PRIVILEGES IN SCHEMA auth, audit GRANT USAGE ON TYPES TO flcapital_runtime;

DO $$
BEGIN
  IF has_schema_privilege('flcapital_runtime', 'auth', 'CREATE')
     OR has_schema_privilege('flcapital_runtime', 'audit', 'CREATE')
     OR EXISTS (
       SELECT FROM pg_class sequence_relation JOIN pg_namespace namespace ON namespace.oid = sequence_relation.relnamespace
       WHERE namespace.nspname = 'auth'
         AND CASE WHEN sequence_relation.relkind = 'S'
           THEN has_sequence_privilege('flcapital_runtime', sequence_relation.oid, 'UPDATE')
           ELSE false END
     )
     OR EXISTS (
       SELECT FROM pg_class object JOIN pg_namespace namespace ON namespace.oid = object.relnamespace
       WHERE namespace.nspname IN ('auth', 'audit') AND object.relkind IN ('r', 'p', 'v', 'm', 'f')
         AND (has_table_privilege('flcapital_runtime', object.oid, 'DELETE')
           OR has_table_privilege('flcapital_runtime', object.oid, 'TRUNCATE')
           OR (namespace.nspname = 'audit' AND has_table_privilege('flcapital_runtime', object.oid, 'UPDATE')))
     )
     OR EXISTS (
       SELECT FROM pg_default_acl defaults
       LEFT JOIN pg_namespace namespace ON namespace.oid = defaults.defaclnamespace
       CROSS JOIN LATERAL aclexplode(defaults.defaclacl) permission
       WHERE defaults.defaclrole = current_user::regrole AND defaults.defaclobjtype IN ('r', 'S')
         AND (defaults.defaclnamespace = 0 OR namespace.nspname IN ('auth', 'audit'))
         AND CASE WHEN permission.grantee = 0 THEN true
           ELSE pg_has_role('flcapital_runtime', permission.grantee, 'MEMBER') END
         AND ((defaults.defaclobjtype = 'S' AND permission.privilege_type = 'UPDATE')
           OR (defaults.defaclobjtype = 'r' AND (permission.privilege_type IN ('DELETE', 'TRUNCATE')
             OR ((defaults.defaclnamespace = 0 OR namespace.nspname = 'audit') AND permission.privilege_type = 'UPDATE'))))
     ) THEN
    RAISE EXCEPTION 'Runtime inherits forbidden mutation or schema privileges; correct its role memberships or PUBLIC grants.';
  END IF;
END $$;
`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    // The cluster-wide role may be an infrastructure-owned login or be used by
    // another database. Rollback revokes this database's grants, never the role.
    await queryRunner.query(`
ALTER DEFAULT PRIVILEGES IN SCHEMA auth, audit REVOKE ALL ON TABLES FROM flcapital_runtime;
ALTER DEFAULT PRIVILEGES IN SCHEMA auth REVOKE ALL ON SEQUENCES FROM flcapital_runtime;
ALTER DEFAULT PRIVILEGES IN SCHEMA auth, audit REVOKE ALL ON TYPES FROM flcapital_runtime;
REVOKE ALL ON ALL TABLES IN SCHEMA auth, audit FROM flcapital_runtime;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA auth FROM flcapital_runtime;
DO $$
DECLARE enum_type record;
BEGIN
  FOR enum_type IN
    SELECT namespace.nspname, type.typname FROM pg_type type
    JOIN pg_namespace namespace ON namespace.oid = type.typnamespace
    WHERE namespace.nspname IN ('auth', 'audit') AND type.typtype = 'e'
  LOOP
    EXECUTE format('REVOKE ALL ON TYPE %I.%I FROM flcapital_runtime', enum_type.nspname, enum_type.typname);
  END LOOP;
END $$;
REVOKE ALL ON SCHEMA auth, audit FROM flcapital_runtime;
`);
  }
}
