import type { DataSource } from 'typeorm';
import { readFile } from 'node:fs/promises';
import type { StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import {
  startPostgresTestContainer,
  type StartedTestDatabase,
} from '../database/postgres-test-container.js';
import { createTestDataSource } from '../database/test-data-source.js';
import { resetAuthDatabase } from '../database/reset-auth-database.js';
import { createTestUser } from '../fixtures/user.fixture.js';
import { AuditEventEntity } from '../../src/audit/entity/audit-event.entity.js';

const INSERT = `INSERT INTO audit.event(action, payload_version, actor_kind, actor_id, resource_type, resource_id, request_id, details)
  VALUES ($1, 1, 'system', 'clock', 'test', '1', 'schema-test', $2::jsonb) RETURNING event_id`;

describe('global audit schema', () => {
  let container: StartedTestDatabase;
  let source: DataSource;
  beforeAll(async () => {
    container = await startPostgresTestContainer();
    source = createTestDataSource(container.getConnectionUri());
    await source.initialize();
    await source.runMigrations();
    await source.query('CREATE ROLE audit_test_runtime NOLOGIN');
    await source.query('GRANT USAGE ON SCHEMA audit TO audit_test_runtime');
    await source.query(
      'GRANT USAGE ON TYPE audit.actor_kind TO audit_test_runtime',
    );
    await source.query(
      'GRANT INSERT, SELECT ON audit.event TO audit_test_runtime',
    );
  });
  beforeEach(async () => resetAuthDatabase(source));
  afterAll(async () => {
    await source?.destroy();
    await container?.stop();
  });

  it('exposes the planned identity, limits, native actor enum, and column comments', async () => {
    const columns = await source.query<
      Array<{ name: string; type: string; comment: string }>
    >(`
      SELECT a.attname AS name, format_type(a.atttypid, a.atttypmod) AS type, col_description(a.attrelid, a.attnum) AS comment
      FROM pg_attribute a WHERE a.attrelid = 'audit.event'::regclass AND a.attnum > 0 AND NOT a.attisdropped`);
    expect(columns).toHaveLength(16);
    expect(columns).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: 'event_id', type: 'uuid' }),
        expect.objectContaining({
          name: 'action',
          type: 'character varying(100)',
        }),
        expect.objectContaining({
          name: 'reason',
          type: 'character varying(500)',
        }),
        expect.objectContaining({
          name: 'occurred_at',
          type: 'timestamp(3) with time zone',
        }),
      ]),
    );
    for (const column of source.getMetadata(AuditEventEntity).columns)
      expect(
        columns.find((entry) => entry.name === column.databaseName)?.comment,
      ).toBe(column.comment);
    expect(
      await source.query(
        `SELECT enumlabel FROM pg_enum WHERE enumtypid = 'audit.actor_kind'::regtype ORDER BY enumsortorder`,
      ),
    ).toEqual([
      { enumlabel: 'user' },
      { enumlabel: 'system' },
      { enumlabel: 'service' },
    ]);
  });

  it('stores UUIDv7 facts while leaving action vocabulary validation to code', async () => {
    const result = await source.query<Array<{ event_id: string }>>(INSERT, [
      'not a registered action!',
      '{}',
    ]);
    expect(result[0]!.event_id).toMatch(/^[0-9a-f-]{14}7[0-9a-f-]{21}$/u);
    expect(
      await source.query(
        `SELECT uuid_extract_version(event_id) AS version FROM audit.event`,
      ),
    ).toEqual([{ version: 7 }]);
    await expect(source.query(INSERT, ['x'.repeat(101), '{}'])).rejects.toThrow(
      'too long',
    );
    await expect(source.query(INSERT, [null, '{}'])).rejects.toThrow(
      'null value',
    );
  });

  it('rejects invalid database shapes and excessive payloads independent of the writer', async () => {
    await expect(source.query(INSERT, ['test.fact', '[]'])).rejects.toThrow(
      'chk_event_details',
    );
    await expect(
      source.query(INSERT, [
        'test.fact',
        JSON.stringify({ value: 'x'.repeat(16385) }),
      ]),
    ).rejects.toThrow('chk_event_details');
    await expect(
      source.query(`INSERT INTO audit.event(action,payload_version,actor_kind,actor_id,resource_type,resource_id,request_id)
      VALUES ('test.fact',0,'system','clock','test','1','test')`),
    ).rejects.toThrow('chk_event_payload_version');
    await expect(
      source.query(`INSERT INTO audit.event(action,payload_version,actor_kind,actor_id,resource_type,resource_id,request_id)
      VALUES ('test.fact',1,'user','1','user','1','test')`),
    ).rejects.toThrow('chk_event_actor');
    const user = await createTestUser(source);
    await expect(
      source.query(
        `INSERT INTO audit.event(action,payload_version,actor_kind,actor_id,actor_user_id,effective_user_id,resource_type,resource_id,request_id)
      VALUES ('test.fact',1,'user','wrong',$1,$1,'user','1','test')`,
        [user.userId],
      ),
    ).rejects.toThrow('chk_event_actor');
  });

  it('guards mutations even for ordinary owner DML, including TRUNCATE', async () => {
    await source.query(INSERT, ['test.fact', '{}']);
    for (const statement of [
      "UPDATE audit.event SET reason = 'Rewrite history'",
      'DELETE FROM audit.event',
      'TRUNCATE audit.event',
    ])
      await expect(source.query(statement)).rejects.toThrow(
        'Audit events are immutable',
      );
    expect(await source.getRepository(AuditEventEntity).count()).toBe(1);
  });

  it('allows insert/read but denies mutation and guard removal under a separate runtime role', async () => {
    await source.transaction(async (manager) => {
      await manager.query('SET LOCAL ROLE audit_test_runtime');
      await manager.query(INSERT, ['test.fact', '{}']);
      expect(
        await manager.query(
          'SELECT count(*)::integer AS count FROM audit.event',
        ),
      ).toEqual([{ count: 1 }]);
    });
    for (const statement of [
      'UPDATE audit.event SET deleted_at = now()',
      'DELETE FROM audit.event',
      'TRUNCATE audit.event',
      'ALTER TABLE audit.event DISABLE TRIGGER trg_event_immutable',
    ])
      await expect(
        source.transaction(async (manager) => {
          await manager.query('SET LOCAL ROLE audit_test_runtime');
          await manager.query(statement);
        }),
      ).rejects.toThrow(/permission denied|must be owner/u);
    expect(await source.getRepository(AuditEventEntity).count()).toBe(1);
  });

  it('executes the grant script and rejects privileged or inherited mutation identities', async () => {
    const postgres = container as StartedPostgreSqlContainer;
    await postgres.copyContentToContainer([
      {
        content: await readFile(
          new URL('../../scripts/grant-audit-runtime.sql', import.meta.url),
          'utf8',
        ),
        target: '/tmp/grant-audit-runtime.sql',
      },
    ]);
    await source.query(
      'CREATE ROLE audit_script_runtime NOLOGIN; CREATE ROLE audit_script_mutators NOLOGIN',
    );
    const grant = (role: string) =>
      postgres.exec([
        'psql',
        '-U',
        postgres.getUsername(),
        '-d',
        postgres.getDatabase(),
        '-v',
        `runtime_role=${role}`,
        '-f',
        '/tmp/grant-audit-runtime.sql',
      ]);
    expect((await grant('audit_script_runtime')).exitCode).toBe(0);
    expect(
      await source.query(`SELECT has_table_privilege('audit_script_runtime','audit.event','INSERT') AS insert,
      has_table_privilege('audit_script_runtime','audit.event','UPDATE') AS update`),
    ).toEqual([{ insert: true, update: false }]);
    expect((await grant(postgres.getUsername())).exitCode).not.toBe(0);
    await source.query(
      'GRANT UPDATE ON audit.event TO audit_script_mutators; GRANT audit_script_mutators TO audit_script_runtime',
    );
    try {
      expect((await grant('audit_script_runtime')).exitCode).not.toBe(0);
    } finally {
      await source.query(
        'REVOKE audit_script_mutators FROM audit_script_runtime',
      );
    }
  });

  it('directly replaces the prior journal without backfill and reverts/reapplies in a disposable database', async () => {
    while (true) {
      const rows = await source.query<Array<{ name: string }>>(
        'SELECT name FROM migrations ORDER BY id DESC LIMIT 1',
      );
      const last = rows[0]!.name;
      await source.undoLastMigration();
      if (last === 'CreateGlobalAudit1794700800000') break;
    }
    try {
      const actor = await createTestUser(source);
      await source.query(
        `INSERT INTO auth.user_administration_event(actor_user_id,target_user_id,actor_session_uuid,type)
        VALUES ($1,$1,'8a56ff84-62c8-4075-bad7-201b022a6991','user_created')`,
        [actor.userId],
      );
    } finally {
      await source.runMigrations();
    }
    expect(
      await source.query(
        "SELECT to_regclass('auth.user_administration_event') AS old_table, to_regtype('auth.user_administration_event_type') AS old_type",
      ),
    ).toEqual([{ old_table: null, old_type: null }]);
    expect(await source.getRepository(AuditEventEntity).count()).toBe(0);
    expect((await source.driver.createSchemaBuilder().log()).upQueries).toEqual(
      [],
    );
  });
});
