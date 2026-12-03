import { DataSource } from 'typeorm';
import {
  startPostgresTestContainer,
  type StartedTestDatabase,
} from '../database/postgres-test-container.js';
import { createTestDataSource } from '../database/test-data-source.js';

const EXPECTED_TABLES = [
  'impersonation_session',
  'login_session',
  'login_session_activity',
  'mfa_authenticator',
  'mfa_failure',
  'refresh_token',
  'refresh_token_family',
  'role',
  'user',
];

describe('authentication schema migrations', () => {
  let container: StartedTestDatabase;
  let dataSource: DataSource;

  beforeAll(async () => {
    container = await startPostgresTestContainer();
    dataSource = createTestDataSource(container.getConnectionUri());
    await dataSource.initialize();
  });

  afterAll(async () => {
    if (dataSource?.isInitialized) {
      await dataSource.destroy();
    }
    await container?.stop();
  });

  it('applies from empty, matches the entities, reverts, and reapplies', async () => {
    expect(await dataSource.showMigrations()).toBe(true);

    const applied = await dataSource.runMigrations();

    expect(applied.map((migration) => migration.name)).toEqual([
      'CreateAuthSchema1792182681849',
      'AddUserManagement1794339387104',
      'RequireUserNames1794614400000',
      'CreateGlobalAudit1794700800000',
      'AddImpersonation1794787200000',
      'GrantRuntimePermissions1794960000000',
      'CreateCustomers1795305600000',
      'AddCustomerIdentity1795305601000',
      'AddCustomerFiles1795305602000',
      'AddCustomerConsents1795305603000',
      'AddCustomerWallets1795305604000',
      'UseDocumentStorageLifecycle1795392000000',
      'AddCustomerAuditSnapshots1795478400000',
      'AddCustomerCountries1795564800000',
      'AddBeorgKycChecks1796083200000',
      'RecordBeorgExchanges1796083201000',
      'AddCustomerInvestorQualification1796256000000',
      'AddCustomerOwnership1796256001000',
      'AddCompanyChecks1796342401000',
    ]);
    expect(await dataSource.showMigrations()).toBe(false);

    const tables = await dataSource.query<Array<{ table_name: string }>>(
      `SELECT table_name
         FROM information_schema.tables
        WHERE table_schema = 'auth' AND table_type = 'BASE TABLE'
        ORDER BY table_name`,
    );
    expect(tables.map((row) => row.table_name)).toEqual(EXPECTED_TABLES);

    const roles = await dataSource.query<
      Array<{ code: string; name: string; deleted_at: Date | null }>
    >(`SELECT code, name, deleted_at FROM auth.role ORDER BY role_id`);
    expect(roles).toEqual([
      { code: 'administrator', name: 'Administrator', deleted_at: null },
      { code: 'user', name: 'User', deleted_at: null },
    ]);

    const primaryKeys = await dataSource.query<
      Array<{
        table_name: string;
        column_name: string;
        data_type: string;
        default_expression: string | null;
      }>
    >(
      `SELECT table_class.relname AS table_name,
              attribute.attname AS column_name,
              format_type(attribute.atttypid, attribute.atttypmod) AS data_type,
              pg_get_expr(default_value.adbin, default_value.adrelid) AS default_expression
         FROM pg_constraint constraint_row
         JOIN pg_class table_class ON table_class.oid = constraint_row.conrelid
         JOIN pg_namespace namespace ON namespace.oid = table_class.relnamespace
         JOIN unnest(constraint_row.conkey) WITH ORDINALITY key_column(attnum, ordinal) ON true
         JOIN pg_attribute attribute
           ON attribute.attrelid = table_class.oid
          AND attribute.attnum = key_column.attnum
         LEFT JOIN pg_attrdef default_value
           ON default_value.adrelid = table_class.oid
          AND default_value.adnum = attribute.attnum
        WHERE namespace.nspname = 'auth' AND constraint_row.contype = 'p'
        ORDER BY table_class.relname, key_column.ordinal`,
    );
    expect(primaryKeys).toHaveLength(EXPECTED_TABLES.length);
    for (const primaryKey of primaryKeys) {
      expect(primaryKey.column_name).toBe(`${primaryKey.table_name}_id`);
      if (primaryKey.table_name === 'impersonation_session') {
        expect(primaryKey.data_type).toBe('uuid');
        expect(primaryKey.default_expression).toBe('uuidv7()');
        continue;
      }
      expect(primaryKey.data_type).toBe('integer');
      expect(primaryKey.default_expression).toContain('nextval(');
    }

    for (const metadata of dataSource.entityMetadatas) {
      if (metadata.schema !== 'auth') continue;
      const tableComment = await dataSource.query<
        Array<{ comment: string | null }>
      >(
        `SELECT obj_description(table_class.oid, 'pg_class') AS comment
           FROM pg_class table_class
           JOIN pg_namespace namespace ON namespace.oid = table_class.relnamespace
          WHERE namespace.nspname = 'auth' AND table_class.relname = $1`,
        [metadata.tableName],
      );
      expect(tableComment[0]?.comment).toBe(metadata.comment);

      for (const column of metadata.columns) {
        const comments = await dataSource.query<Array<{ comment: string }>>(
          `SELECT col_description(table_class.oid, attribute.attnum) AS comment
             FROM pg_class table_class
             JOIN pg_namespace namespace ON namespace.oid = table_class.relnamespace
             JOIN pg_attribute attribute ON attribute.attrelid = table_class.oid
            WHERE namespace.nspname = 'auth'
              AND table_class.relname = $1
              AND attribute.attname = $2`,
          [metadata.tableName, column.databaseName],
        );
        expect(comments[0]?.comment).toBe(column.comment);
      }
    }

    const constraintNames = await dataSource.query<Array<{ name: string }>>(
      `SELECT constraint_name AS name
         FROM information_schema.table_constraints
        WHERE constraint_schema = 'auth'
        ORDER BY constraint_name`,
    );
    expect(constraintNames.map((row) => row.name)).toEqual(
      expect.arrayContaining([
        'chk_user_auth_version_positive',
        'chk_user_first_name_present',
        'chk_user_middle_name_present',
        'chk_user_last_name_present',
        'chk_user_temporary_password_state',
        'chk_login_session_authentication_methods',
        'chk_login_session_revocation_state',
        'uq_refresh_token_family_link',
      ]),
    );
    expect(constraintNames.map((row) => row.name)).not.toEqual(
      expect.arrayContaining([
        'chk_user_status',
        'chk_login_session_device_type',
        'chk_login_session_revoke_reason',
        'chk_refresh_token_family_revoke_reason',
      ]),
    );

    const enums = await dataSource.query<
      Array<{ type_name: string; labels: string[]; comment: string | null }>
    >(
      `SELECT type_row.typname AS type_name,
              array_agg(enum_row.enumlabel::text ORDER BY enum_row.enumsortorder) AS labels,
              obj_description(type_row.oid, 'pg_type') AS comment
         FROM pg_type type_row
         JOIN pg_namespace namespace ON namespace.oid = type_row.typnamespace
         JOIN pg_enum enum_row ON enum_row.enumtypid = type_row.oid
        WHERE namespace.nspname = 'auth'
        GROUP BY type_row.oid, type_row.typname
        ORDER BY type_row.typname`,
    );
    expect(enums).toEqual([
      {
        type_name: 'authentication_method',
        labels: ['pwd', 'mfa'],
        comment: expect.any(String),
      },
      {
        type_name: 'impersonation_end_reason',
        labels: ['manual', 'sign_out', 'expired', 'revoked'],
        comment: expect.any(String),
      },
      {
        type_name: 'login_session_activity_type',
        labels: ['sign_in', 'access', 'refresh'],
        comment: expect.any(String),
      },
      {
        type_name: 'role_code',
        labels: ['administrator', 'user'],
        comment: expect.any(String),
      },
      {
        type_name: 'session_device_type',
        labels: ['desktop', 'mobile', 'tablet', 'unknown'],
        comment: expect.any(String),
      },
      {
        type_name: 'session_revoke_reason',
        labels: [
          'user_sign_out',
          'sign_out_all',
          'password_change',
          'password_reset',
          'mfa_change',
          'account_disabled',
          'refresh_reuse',
          'token_revoked',
        ],
        comment: expect.any(String),
      },
      {
        type_name: 'user_status',
        labels: ['active', 'disabled', 'locked'],
        comment: expect.any(String),
      },
    ]);

    const publicEnums = await dataSource.query<Array<{ count: number }>>(
      `SELECT count(*)::integer AS count
         FROM pg_type type_row
         JOIN pg_namespace namespace ON namespace.oid = type_row.typnamespace
        WHERE namespace.nspname = 'public'
          AND type_row.typname IN (
            'authentication_method',
            'login_session_activity_type',
            'role_code',
            'session_device_type',
            'session_revoke_reason',
            'user_administration_event_type',
            'user_status'
          )`,
    );
    expect(publicEnums).toEqual([{ count: 0 }]);

    const enumColumns = await dataSource.query<
      Array<{ table_name: string; column_name: string; data_type: string }>
    >(
      `SELECT table_class.relname AS table_name,
              attribute.attname AS column_name,
              format_type(attribute.atttypid, attribute.atttypmod) AS data_type
         FROM pg_attribute attribute
         JOIN pg_class table_class ON table_class.oid = attribute.attrelid
         JOIN pg_namespace namespace ON namespace.oid = table_class.relnamespace
        WHERE namespace.nspname = 'auth'
          AND (table_class.relname, attribute.attname) IN (
            ('role', 'code'),
            ('user', 'status'),
            ('refresh_token_family', 'revoke_reason'),
            ('login_session', 'revoke_reason'),
            ('login_session', 'last_device_type'),
            ('login_session', 'authentication_methods'),
            ('login_session_activity', 'activity_type'),
            ('login_session_activity', 'device_type'),
            ('user_administration_event', 'type')
          )
        ORDER BY table_class.relname, attribute.attname`,
    );
    expect(enumColumns).toEqual([
      {
        table_name: 'login_session',
        column_name: 'authentication_methods',
        data_type: 'auth.authentication_method[]',
      },
      {
        table_name: 'login_session',
        column_name: 'last_device_type',
        data_type: 'auth.session_device_type',
      },
      {
        table_name: 'login_session',
        column_name: 'revoke_reason',
        data_type: 'auth.session_revoke_reason',
      },
      {
        table_name: 'login_session_activity',
        column_name: 'activity_type',
        data_type: 'auth.login_session_activity_type',
      },
      {
        table_name: 'login_session_activity',
        column_name: 'device_type',
        data_type: 'auth.session_device_type',
      },
      {
        table_name: 'refresh_token_family',
        column_name: 'revoke_reason',
        data_type: 'auth.session_revoke_reason',
      },
      {
        table_name: 'role',
        column_name: 'code',
        data_type: 'auth.role_code',
      },
      {
        table_name: 'user',
        column_name: 'status',
        data_type: 'auth.user_status',
      },
    ]);

    const deletedAtTables = await dataSource.query<
      Array<{ table_name: string }>
    >(
      `SELECT table_name
         FROM information_schema.columns
        WHERE table_schema = 'auth' AND column_name = 'deleted_at'
        ORDER BY table_name`,
    );
    expect(deletedAtTables.map((row) => row.table_name)).toEqual(
      EXPECTED_TABLES,
    );

    const foreignKeys = await dataSource.query<
      Array<{ constraint_name: string; delete_action: string }>
    >(
      `SELECT constraint_row.conname AS constraint_name,
              constraint_row.confdeltype AS delete_action
         FROM pg_constraint constraint_row
         JOIN pg_class table_class ON table_class.oid = constraint_row.conrelid
         JOIN pg_namespace namespace ON namespace.oid = table_class.relnamespace
        WHERE namespace.nspname = 'auth'
          AND constraint_row.contype = 'f'`,
    );
    expect(foreignKeys.length).toBeGreaterThan(0);
    expect(
      foreignKeys.every((foreignKey) =>
        ['a', 'r'].includes(foreignKey.delete_action),
      ),
    ).toBe(true);

    const authenticatorConstraint = await dataSource.query<
      Array<{ definition: string }>
    >(
      `SELECT pg_get_constraintdef(constraint_row.oid) AS definition
         FROM pg_constraint constraint_row
         JOIN pg_class table_class ON table_class.oid = constraint_row.conrelid
         JOIN pg_namespace namespace ON namespace.oid = table_class.relnamespace
        WHERE namespace.nspname = 'auth'
          AND table_class.relname = 'mfa_authenticator'
          AND constraint_row.conname = 'chk_mfa_authenticator_secret_state'`,
    );
    expect(authenticatorConstraint[0]?.definition).toContain(
      'deleted_at IS NULL',
    );
    expect(authenticatorConstraint[0]?.definition).toContain(
      'pending_secret IS NULL',
    );

    const activeIndexes = await dataSource.query<
      Array<{ index_name: string; index_definition: string }>
    >(
      `SELECT index_class.relname AS index_name,
              pg_get_indexdef(index_class.oid) AS index_definition
         FROM pg_class index_class
         JOIN pg_namespace namespace ON namespace.oid = index_class.relnamespace
        WHERE namespace.nspname = 'auth'
          AND index_class.relname IN (
            'idx_login_session_active_expires_at',
            'idx_mfa_failure_active_user_failed_at',
            'idx_refresh_token_active_expires_at',
            'idx_refresh_token_family_active_expires_at',
            'idx_refresh_token_family_active_revoked_at'
          )
        ORDER BY index_class.relname`,
    );
    expect(activeIndexes).toHaveLength(5);
    for (const index of activeIndexes) {
      expect(index.index_definition).toContain('deleted_at IS NULL');
    }

    const activityIndex = await dataSource.query<
      Array<{ index_definition: string }>
    >(
      `SELECT pg_get_indexdef(index_class.oid) AS index_definition
         FROM pg_class index_class
         JOIN pg_namespace namespace ON namespace.oid = index_class.relnamespace
        WHERE namespace.nspname = 'auth'
          AND index_class.relname = 'idx_login_session_activity_session_occurred'`,
    );
    expect(activityIndex[0]?.index_definition).toContain(
      'occurred_at DESC, login_session_activity_id DESC',
    );
    expect(activityIndex[0]?.index_definition).toContain(
      'WHERE (deleted_at IS NULL)',
    );

    const schemaDrift = await dataSource.driver.createSchemaBuilder().log();
    expect(schemaDrift.upQueries).toEqual([]);

    for (const _migration of applied) await dataSource.undoLastMigration();
    expect(await dataSource.showMigrations()).toBe(true);
    expect(
      await dataSource.query(`SELECT to_regnamespace('auth') AS auth_schema`),
    ).toEqual([{ auth_schema: null }]);

    await dataSource.runMigrations();
    expect(await dataSource.showMigrations()).toBe(false);
    expect(
      await dataSource.query(
        `SELECT to_regclass('auth.login_session') AS login_session`,
      ),
    ).toEqual([{ login_session: 'auth.login_session' }]);
  });
});
