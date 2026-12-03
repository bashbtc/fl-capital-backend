import type { INestApplicationContext } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { execFile } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { DataSource } from 'typeorm';
import { PasswordHasherService } from '../../src/auth/service/password-hasher.service.js';
import { APPLICATION_ENVIRONMENT_KEYS } from '../../src/config/configuration.keys.js';
import { UserEntity } from '../../src/users/entity/user.entity.js';
import { RoleEntity } from '../../src/users/entity/role.entity.js';
import { MfaAuthenticatorEntity } from '../../src/auth/entity/mfa-authenticator.entity.js';
import { RefreshTokenFamilyEntity } from '../../src/auth/entity/refresh-token-family.entity.js';
import { LoginSessionEntity } from '../../src/sessions/entity/login-session.entity.js';
import { AuditEventEntity } from '../../src/audit/entity/audit-event.entity.js';
import type { UsersService } from '../../src/users/service/users.service.js';
import {
  startPostgresTestContainer,
  type StartedTestDatabase,
} from '../database/postgres-test-container.js';
import { createTestDataSource } from '../database/test-data-source.js';

describe('administrator bootstrap', () => {
  let database: StartedTestDatabase;
  let source: DataSource;
  let app: INestApplicationContext | undefined;
  const originalDatabaseUrl = process.env.DATABASE_URL;
  const originalNodeEnvironment = process.env.NODE_ENV;

  beforeAll(async () => {
    await promisify(execFile)(
      process.execPath,
      [resolve('node_modules/@nestjs/cli/bin/nest.js'), 'build'],
      { timeout: 30_000 },
    );
    database = await startPostgresTestContainer();
    process.env.DATABASE_URL = database.getConnectionUri();
    process.env.NODE_ENV = 'test';

    source = createTestDataSource(database.getConnectionUri());
    await source.initialize();
    await source.runMigrations();
  });

  afterAll(async () => {
    await app?.close();
    if (source?.isInitialized) await source.destroy();
    await database?.stop();
    restoreEnvironment('DATABASE_URL', originalDatabaseUrl);
    restoreEnvironment('NODE_ENV', originalNodeEnvironment);
  });

  it('starts the focused context and provisions an administrator', async () => {
    const [{ AdministratorBootstrapModule }, { UsersService }] =
      await Promise.all([
        import('../../src/users/bootstrap/administrator-bootstrap.module.js'),
        import('../../src/users/service/users.service.js'),
      ]);
    app = await NestFactory.createApplicationContext(
      AdministratorBootstrapModule,
      { logger: false },
    );

    const result = await app
      .get<UsersService>(UsersService)
      .provision('administrator@example.com', 'administrator', {
        firstName: 'Admin',
        middleName: 'Test',
        lastName: 'User',
      });

    expect(result.user).toMatchObject({
      email: 'administrator@example.com',
      mustChangePassword: true,
      role: expect.objectContaining({ code: 'administrator' }),
    });
    expect(result.temporaryPassword).not.toBe('');
    expect(result.user.temporaryPasswordExpiresAt).toBeInstanceOf(Date);
    expect(app.get(DataSource).isInitialized).toBe(true);
  });

  it('runs the actual production CLI with credentials only in its mounted .env', async () => {
    const before = Date.now();
    const { stdout } = await runProductionCli('file-admin@example.com');
    const after = Date.now();
    const password = /^Temporary password: (.+)$/m.exec(stdout)?.[1];
    if (!password) throw new Error('CLI did not emit its temporary password');

    const user = await source
      .getRepository(UserEntity)
      .createQueryBuilder('user')
      .addSelect('user.passwordHash')
      .innerJoinAndSelect('user.role', 'role')
      .where('user.email = :email', { email: 'file-admin@example.com' })
      .getOneOrFail();

    expect(user).toMatchObject({
      firstName: 'File',
      middleName: 'Environment',
      lastName: 'Administrator',
      mustChangePassword: true,
      role: expect.objectContaining({ code: 'administrator' }),
    });
    expect(
      await new PasswordHasherService().verify(user.passwordHash, password),
    ).toBe(true);
    expect(user.temporaryPasswordExpiresAt?.getTime()).toBeGreaterThanOrEqual(
      before + 120_000,
    );
    expect(user.temporaryPasswordExpiresAt?.getTime()).toBeLessThanOrEqual(
      after + 120_000,
    );
  });

  it.each([
    ['AUTH_JWT_SECRET', ''],
    ['AUTH_MFA_ENCRYPTION_KEYS', ''],
    ['AUTH_TEMPORARY_PASSWORD_SECONDS', 'invalid'],
  ])('rejects invalid file-only %s before provisioning', async (key, value) => {
    await expect(
      runProductionCli('invalid-file-admin@example.com', { [key]: value }),
    ).rejects.toMatchObject({ stderr: expect.stringContaining(key) });
    expect(
      await source.getRepository(UserEntity).existsBy({
        email: 'invalid-file-admin@example.com',
      }),
    ).toBe(false);
  });

  it('reissues an expired pending credential through the real CLI and commits its audit fact', async () => {
    const email = 'recover-pending@example.com';
    const created = await runProductionCli(email);
    const oldPassword = temporaryPassword(created.stdout);
    await source
      .getRepository(UserEntity)
      .update(
        { email },
        { temporaryPasswordExpiresAt: new Date(Date.now() - 1000) },
      );
    const before = await credentialRecord(email);
    const recovered = await runProductionCli(email, {}, true);
    const password = temporaryPassword(recovered.stdout);
    const after = await credentialRecord(email);
    const hasher = new PasswordHasherService();
    expect(await hasher.verify(after.passwordHash, password)).toBe(true);
    expect(await hasher.verify(after.passwordHash, oldPassword)).toBe(false);
    expect(after.authVersion).toBe(before.authVersion + 1);
    expect(after.mustChangePassword).toBe(true);
    expect(after.temporaryPasswordExpiresAt!.getTime()).toBeGreaterThan(
      Date.now(),
    );
    expect([after.firstName, after.middleName, after.lastName]).toEqual([
      before.firstName,
      before.middleName,
      before.lastName,
    ]);
    const event = await source.getRepository(AuditEventEntity).findOneByOrFail({
      action: 'user.password_reset',
      resourceId: String(after.userId),
    });
    expect(event).toMatchObject({
      actorKind: 'service',
      actorId: 'administrator-bootstrap-cli',
      actorUserId: null,
      actorSessionUuid: null,
      resourceType: 'user',
      reason: 'Reissue unused administrator bootstrap password',
      details: {},
    });
  });

  it.each([
    'regular',
    'blocked',
    'permanent',
    'deleted',
    'mfa-history',
    'session-history',
  ])(
    'refuses recovery for %s without replacing its credential',
    async (state) => {
      const email = `recover-${state}@example.com`;
      await runProductionCli(email);
      const user = await credentialRecord(email);
      const users = source.getRepository(UserEntity);
      if (state === 'regular') {
        const role = await source
          .getRepository(RoleEntity)
          .findOneByOrFail({ code: 'user' });
        await users.update(user.userId, { roleId: role.roleId });
      } else if (state === 'blocked') {
        await users.update(user.userId, { status: 'disabled' });
      } else if (state === 'permanent') {
        await users.update(user.userId, {
          mustChangePassword: false,
          temporaryPasswordExpiresAt: null,
        });
      } else if (state === 'deleted') {
        await users.softDelete(user.userId);
      } else if (state === 'mfa-history') {
        await source.getRepository(MfaAuthenticatorEntity).save({
          userId: user.userId,
          secret: null,
          confirmed: false,
          deletedAt: new Date(),
        });
      } else {
        const sessionUuid = randomUUID();
        const expiresAt = new Date(Date.now() + 3_600_000);
        const family = await source
          .getRepository(RefreshTokenFamilyEntity)
          .save({
            userId: user.userId,
            sessionUuid,
            familyKey: randomUUID(),
            expiresAt,
          });
        await source.getRepository(LoginSessionEntity).save({
          userId: user.userId,
          sessionUuid,
          refreshTokenFamilyId: family.refreshTokenFamilyId,
          authVersion: user.authVersion,
          lastSeenAt: new Date(),
          expiresAt,
          authenticationMethods: ['pwd'],
          deletedAt: new Date(),
        });
      }
      await expect(runProductionCli(email, {}, true)).rejects.toMatchObject({
        stderr: expect.stringContaining('Recovery is only available'),
      });
      const after = await credentialRecord(email);
      expect(after.passwordHash === user.passwordHash).toBe(true);
      expect(after.authVersion).toBe(user.authVersion);
      expect(
        await source.getRepository(AuditEventEntity).countBy({
          action: 'user.password_reset',
          resourceId: String(user.userId),
        }),
      ).toBe(0);
    },
  );

  it('rolls back the password and version if the journal insert fails', async () => {
    const email = 'recover-audit-failure@example.com';
    await runProductionCli(email);
    const before = await credentialRecord(email);
    await source.query(`ALTER TABLE audit.event ADD CONSTRAINT test_bootstrap_audit_failure
      CHECK (reason IS DISTINCT FROM 'Reissue unused administrator bootstrap password') NOT VALID`);
    try {
      await expect(runProductionCli(email, {}, true)).rejects.toMatchObject({
        stderr: expect.stringContaining('Administrator command failed'),
      });
    } finally {
      await source.query(
        'ALTER TABLE audit.event DROP CONSTRAINT test_bootstrap_audit_failure',
      );
    }
    const after = await credentialRecord(email);
    expect(after.passwordHash === before.passwordHash).toBe(true);
    expect(after.authVersion).toBe(before.authVersion);
    expect(after.temporaryPasswordExpiresAt).toEqual(
      before.temporaryPasswordExpiresAt,
    );
    expect(
      await source.getRepository(AuditEventEntity).countBy({
        action: 'user.password_reset',
        resourceId: String(before.userId),
      }),
    ).toBe(0);
  });

  function credentialRecord(email: string) {
    return source
      .getRepository(UserEntity)
      .createQueryBuilder('user')
      .withDeleted()
      .addSelect('user.passwordHash')
      .where('user.email = :email', { email })
      .getOneOrFail();
  }

  async function runProductionCli(
    email: string,
    overrides: Record<string, string> = {},
    reissue = false,
  ) {
    const directory = await mkdtemp(
      join(tmpdir(), 'flcapital-admin-bootstrap-'),
    );
    const environment = { ...process.env };
    for (const key of APPLICATION_ENVIRONMENT_KEYS) delete environment[key];
    // Match the runtime image: NODE_ENV is exported, credentials are file-only.
    environment.NODE_ENV = 'production';
    const settings = {
      NODE_ENV: 'production',
      DATABASE_URL: database.getConnectionUri(),
      DATABASE_SSL: 'false',
      AUTH_JWT_SECRET: randomBytes(32).toString('base64'),
      AUTH_MFA_ENCRYPTION_KEYS: randomBytes(32).toString('base64'),
      AUTH_TEMPORARY_PASSWORD_SECONDS: '120',
      ...overrides,
    };
    try {
      await writeFile(
        join(directory, '.env'),
        Object.entries(settings)
          .map(([key, value]) => `${key}=${value}`)
          .join('\n'),
        { mode: 0o600 },
      );
      return await promisify(execFile)(
        process.execPath,
        [
          resolve('dist/users/bootstrap/create-administrator.js'),
          ...(reissue
            ? ['--reissue-pending', email]
            : [email, 'File', 'Environment', 'Administrator']),
        ],
        { cwd: directory, env: environment, timeout: 30_000 },
      );
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  }
});

function temporaryPassword(stdout: string): string {
  const password = /^Temporary password: (.+)$/m.exec(stdout)?.[1];
  if (!password) throw new Error('CLI did not emit its temporary password');
  return password;
}

function restoreEnvironment(key: string, value: string | undefined): void {
  if (value === undefined) {
    delete process.env[key];
  } else {
    process.env[key] = value;
  }
}
