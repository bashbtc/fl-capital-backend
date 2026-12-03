import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { resolve } from 'node:path';
import { promisify } from 'node:util';
import type { DataSource } from 'typeorm';
import { UserEntity } from '../../src/users/entity/user.entity.js';
import {
  startPostgresTestContainer,
  type StartedTestDatabase,
} from '../database/postgres-test-container.js';
import { createTestDataSource } from '../database/test-data-source.js';

const MIGRATION = 'GrantRuntimePermissions1794960000000';
const INSERT_EVENT = `INSERT INTO audit.event(action,payload_version,actor_kind,actor_id,resource_type,resource_id,request_id)
  VALUES ('test.permissions_verified',1,'service','migration-test','test','1','migration-test') RETURNING event_id`;

describe('automatic runtime database permissions', () => {
  let container: StartedTestDatabase;
  let owner: DataSource;
  let runtime: DataSource;
  const password = randomBytes(32).toString('hex');

  beforeAll(async () => {
    await promisify(execFile)(
      process.execPath,
      [resolve('node_modules/@nestjs/cli/bin/nest.js'), 'build'],
      { timeout: 30_000 },
    );
    container = await startPostgresTestContainer();
    owner = createTestDataSource(container.getConnectionUri());
    await owner.initialize();
    // Represents infrastructure provisioning: a login, with no object grants.
    await owner.query(
      `CREATE ROLE flcapital_runtime LOGIN PASSWORD '${password}' NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS`,
    );
  });

  afterAll(async () => {
    if (runtime?.isInitialized) await runtime.destroy();
    if (owner?.isInitialized) await owner.destroy();
    await container?.stop();
  });

  it('runs only the standard production migration command, then provisions through the runtime connection', async () => {
    const { stdout } = await promisify(execFile)(
      'npm',
      ['run', 'migration:run:prod'],
      {
        env: migrationEnvironment(container.getConnectionUri()),
        timeout: 30_000,
      },
    );
    expect(
      stdout.includes(`Migration ${MIGRATION} has been executed successfully`),
    ).toBe(true);
    expect(await owner.showMigrations()).toBe(false);

    const url = new URL(container.getConnectionUri());
    url.username = 'flcapital_runtime';
    url.password = password;
    runtime = createTestDataSource(url.toString());
    await runtime.initialize();
    const created = await promisify(execFile)(
      process.execPath,
      [
        resolve('dist/users/bootstrap/create-administrator.js'),
        'migration-admin@example.com',
        'Migration',
        'Runtime',
        'Administrator',
      ],
      {
        env: {
          ...migrationEnvironment(url.toString()),
          AUTH_JWT_SECRET: randomBytes(32).toString('hex'),
          AUTH_MFA_ENCRYPTION_KEYS: randomBytes(32).toString('hex'),
        },
        timeout: 30_000,
      },
    );
    expect(created.stdout.includes('Temporary password: ')).toBe(true);
    const user = await runtime
      .getRepository(UserEntity)
      .findOneByOrFail({ email: 'migration-admin@example.com' });
    expect(user.mustChangePassword).toBe(true);
    await runtime
      .getRepository(UserEntity)
      .update(user.userId, { middleName: 'Updated' });
    expect(
      (
        await runtime
          .getRepository(UserEntity)
          .findOneByOrFail({ userId: user.userId })
      ).middleName,
    ).toBe('Updated');
    const events =
      await runtime.query<Array<{ event_id: string }>>(INSERT_EVENT);
    expect(events[0]!.event_id).toMatch(/^[0-9a-f-]{14}7/u);
    expect(
      await runtime.query('SELECT count(*)::integer AS count FROM audit.event'),
    ).toEqual([{ count: 1 }]);
    for (const sql of [
      'DELETE FROM auth."user" WHERE false',
      'UPDATE audit.event SET details = details',
      'DELETE FROM audit.event',
      'TRUNCATE audit.event',
      'ALTER TABLE audit.event DISABLE TRIGGER trg_event_immutable',
      'CREATE TABLE auth.runtime_must_not_create (id integer)',
      'CREATE TABLE audit.runtime_must_not_create (id integer)',
    ])
      await expect(runtime.query(sql)).rejects.toThrow(
        /permission denied|must be owner/u,
      );
  });

  it('reverts and reapplies access without losing users, audit facts or login credentials', async () => {
    await revertThroughRuntimeGrants(owner);
    await expect(
      runtime.query('SELECT user_id FROM auth."user"'),
    ).rejects.toThrow('permission denied');
    await owner.runMigrations();
    await runtime.destroy();
    await runtime.initialize();
    expect(await runtime.getRepository(UserEntity).count()).toBe(1);
    expect(
      await runtime.query('SELECT count(*)::integer AS count FROM audit.event'),
    ).toEqual([{ count: 1 }]);
  });

  it('automatically grants safe defaults to subsequent auth and audit objects', async () => {
    await owner.query(`CREATE TABLE auth.future_permission_probe (id bigserial PRIMARY KEY, value text);
      CREATE TABLE audit.future_permission_probe (id uuid DEFAULT uuidv7(), value text);
      CREATE TYPE auth.future_permission_kind AS ENUM ('test')`);
    try {
      await runtime.query(
        'INSERT INTO auth.future_permission_probe(value) VALUES ($1)',
        ['created'],
      );
      await runtime.query(
        'UPDATE auth.future_permission_probe SET value = $1',
        ['updated'],
      );
      expect(
        await runtime.query('SELECT value FROM auth.future_permission_probe'),
      ).toEqual([{ value: 'updated' }]);
      await runtime.query(
        'INSERT INTO audit.future_permission_probe(value) VALUES ($1)',
        ['fact'],
      );
      expect(
        await runtime.query('SELECT value FROM audit.future_permission_probe'),
      ).toEqual([{ value: 'fact' }]);
      await expect(
        runtime.query('DELETE FROM auth.future_permission_probe'),
      ).rejects.toThrow('permission denied');
      await expect(
        runtime.query('UPDATE audit.future_permission_probe SET value = value'),
      ).rejects.toThrow('permission denied');
      await expect(
        runtime.query("SELECT setval('auth.future_permission_probe_id_seq',1)"),
      ).rejects.toThrow('permission denied');
      expect(
        await runtime.query(
          "SELECT has_type_privilege(current_user,'auth.future_permission_kind','USAGE') AS allowed",
        ),
      ).toEqual([{ allowed: true }]);
    } finally {
      await owner.query(
        'DROP TABLE auth.future_permission_probe; DROP TABLE audit.future_permission_probe; DROP TYPE auth.future_permission_kind',
      );
    }
  });

  it('refuses an elevated runtime role before committing grants', async () => {
    await revertThroughRuntimeGrants(owner);
    await owner.query('ALTER ROLE flcapital_runtime SUPERUSER');
    try {
      await expect(owner.runMigrations()).rejects.toThrow(
        'Runtime must be a nonprivileged identity',
      );
    } finally {
      await owner.query('ALTER ROLE flcapital_runtime NOSUPERUSER');
    }
    expect(
      await owner.query(
        "SELECT has_schema_privilege('flcapital_runtime','auth','USAGE') AS allowed",
      ),
    ).toEqual([{ allowed: false }]);
    expect(await owner.showMigrations()).toBe(true);
    await owner.runMigrations();
  });

  it('lets infrastructure bind a differently named login to the stable permission role', async () => {
    await owner.query(
      'CREATE ROLE runtime_alias NOLOGIN NOINHERIT; GRANT flcapital_runtime TO runtime_alias WITH INHERIT TRUE',
    );
    try {
      await owner.transaction(async (manager) => {
        await manager.query('SET LOCAL ROLE runtime_alias');
        expect(
          await manager.query(
            'SELECT count(*)::integer AS count FROM auth.role',
          ),
        ).toEqual([{ count: 2 }]);
        expect(
          await manager.query(
            'SELECT count(*)::integer AS count FROM audit.event',
          ),
        ).toEqual([{ count: 1 }]);
      });
    } finally {
      await owner.query(
        'REVOKE flcapital_runtime FROM runtime_alias; DROP ROLE runtime_alias',
      );
    }
  });

  it('refuses inherited owner membership', async () => {
    await revertThroughRuntimeGrants(owner);
    const ownerRole = new URL(container.getConnectionUri()).username;
    await owner.query(`GRANT "${ownerRole}" TO flcapital_runtime`);
    try {
      await expect(owner.runMigrations()).rejects.toThrow(
        'without application ownership or owner membership',
      );
    } finally {
      await owner.query(`REVOKE "${ownerRole}" FROM flcapital_runtime`);
      await owner.runMigrations();
    }
  });

  it('rolls back all grants when inherited journal mutation privileges remain', async () => {
    await revertThroughRuntimeGrants(owner);
    await owner.query(
      'CREATE ROLE unsafe_audit_mutator NOLOGIN; GRANT UPDATE ON audit.event TO unsafe_audit_mutator; GRANT unsafe_audit_mutator TO flcapital_runtime',
    );
    try {
      await expect(owner.runMigrations()).rejects.toThrow(
        'Runtime inherits forbidden mutation',
      );
      expect(
        await owner.query(
          "SELECT has_table_privilege('flcapital_runtime','audit.event','SELECT') AS allowed",
        ),
      ).toEqual([{ allowed: false }]);
      expect(await owner.showMigrations()).toBe(true);
    } finally {
      await owner.query(
        'REVOKE unsafe_audit_mutator FROM flcapital_runtime; REVOKE UPDATE ON audit.event FROM unsafe_audit_mutator; DROP ROLE unsafe_audit_mutator',
      );
      await owner.runMigrations();
    }
  });

  it('refuses unsafe PUBLIC defaults that would permit rewriting future audit tables', async () => {
    await revertThroughRuntimeGrants(owner);
    await owner.query(
      'ALTER DEFAULT PRIVILEGES GRANT UPDATE ON TABLES TO PUBLIC',
    );
    try {
      await expect(owner.runMigrations()).rejects.toThrow(
        'Runtime inherits forbidden mutation',
      );
    } finally {
      await owner.query(
        'ALTER DEFAULT PRIVILEGES REVOKE UPDATE ON TABLES FROM PUBLIC',
      );
      await owner.runMigrations();
    }
  });

  it('works with a preprovisioned runtime login and a migration owner without CREATEROLE', async () => {
    const migrationPassword = randomBytes(32).toString('hex');
    await owner.query(
      `CREATE ROLE limited_migrator LOGIN PASSWORD '${migrationPassword}' NOSUPERUSER NOCREATEDB NOCREATEROLE`,
    );
    await owner.query(
      'CREATE DATABASE limited_migration OWNER limited_migrator',
    );
    const migrationUrl = new URL(container.getConnectionUri());
    migrationUrl.pathname = '/limited_migration';
    migrationUrl.username = 'limited_migrator';
    migrationUrl.password = migrationPassword;
    const limited = createTestDataSource(migrationUrl.toString());
    const runtimeUrl = new URL(migrationUrl);
    runtimeUrl.username = 'flcapital_runtime';
    runtimeUrl.password = password;
    const limitedRuntime = createTestDataSource(runtimeUrl.toString());
    try {
      await limited.initialize();
      await limited.runMigrations();
      await limitedRuntime.initialize();
      expect(
        await limitedRuntime.query(
          'SELECT count(*)::integer AS count FROM auth.role',
        ),
      ).toEqual([{ count: 2 }]);
      await limitedRuntime.query(INSERT_EVENT);
    } finally {
      if (limitedRuntime.isInitialized) await limitedRuntime.destroy();
      if (limited.isInitialized) await limited.destroy();
      await owner.query('DROP DATABASE limited_migration');
      await owner.query('DROP ROLE limited_migrator');
    }
  });
});

function migrationEnvironment(url: string): NodeJS.ProcessEnv {
  return {
    ...process.env,
    NODE_ENV: 'production',
    DATABASE_URL: url,
    DATABASE_SSL: 'false',
  };
}

async function revertThroughRuntimeGrants(source: DataSource): Promise<void> {
  while (true) {
    const rows = await source.query<Array<{ name: string }>>(
      'SELECT name FROM migrations ORDER BY id DESC LIMIT 1',
    );
    if (!rows.length)
      throw new Error('Runtime-grants migration was not applied');
    const latest = rows[0]!.name;
    await source.undoLastMigration();
    if (latest === MIGRATION) return;
  }
}
