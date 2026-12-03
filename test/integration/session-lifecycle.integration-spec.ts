import { RoleEntity } from '../../src/users/entity/role.entity.js';
import { UserRepository } from '../../src/users/repository/user.repository.js';
import { AuditRepository } from '../../src/audit/repository/audit.repository.js';
import { AuditWriter } from '../../src/audit/service/audit-writer.service.js';
import { AuditEventRegistry } from '../../src/audit/audit-event.registry.js';
import { AuditContextFactory } from '../../src/audit/service/audit-context.factory.js';
import { USER_AUDIT_DEFINITIONS } from '../../src/users/audit/user-audit.definitions.js';
import { UserActivityRepository } from '../../src/users/repository/user-activity.repository.js';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { RefreshTokenFamilyEntity } from '../../src/auth/entity/refresh-token-family.entity.js';
import { RefreshTokenEntity } from '../../src/auth/entity/refresh-token.entity.js';
import { MfaFailureEntity } from '../../src/auth/entity/mfa-failure.entity.js';
import { MfaFailureRepository } from '../../src/auth/repository/mfa-failure.repository.js';
import { MfaLifecycleRepository } from '../../src/auth/repository/mfa-lifecycle.repository.js';
import { PasswordHasherService } from '../../src/auth/service/password-hasher.service.js';
import { CapabilityCheckerService } from '../../src/authorization/service/capability-checker.service.js';
import type { IpGeolocationProvider } from '../../src/geoip/provider/ip-geolocation.provider.js';
import { LoginSessionEntity } from '../../src/sessions/entity/login-session.entity.js';
import { LoginSessionActivityEntity } from '../../src/sessions/entity/login-session-activity.entity.js';
import { SessionRepository } from '../../src/sessions/repository/session.repository.js';
import { SessionRetentionRepository } from '../../src/sessions/repository/session-retention.repository.js';
import { SessionClientInfoService } from '../../src/sessions/service/session-client-info.service.js';
import { SessionClientIpService } from '../../src/sessions/service/session-client-ip.service.js';
import { SessionCleanupService } from '../../src/sessions/service/session-cleanup.service.js';
import { SessionsService } from '../../src/sessions/service/sessions.service.js';
import { UserEntity } from '../../src/users/entity/user.entity.js';
import { UserAdministrationRepository } from '../../src/users/repository/user-administration.repository.js';
import { UserAdministrationService } from '../../src/users/service/user-administration.service.js';
import { UsersService } from '../../src/users/service/users.service.js';
import {
  startPostgresTestContainer,
  type StartedTestDatabase,
} from '../database/postgres-test-container.js';
import { resetAuthDatabase } from '../database/reset-auth-database.js';
import { createTestDataSource } from '../database/test-data-source.js';
import { createTestUser } from '../fixtures/user.fixture.js';

const CURRENT_PASSWORD = 'Current-password-2026!';
const REPLACEMENT_PASSWORD = 'Replacement-password-2026!';
const USER_AGENT =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/125.0 Safari/537.36';

describe('authentication session lifecycle', () => {
  let container: StartedTestDatabase;
  let dataSource: DataSource;
  let sessions: SessionsService;
  let sessionRepository: SessionRepository;
  let users: UsersService;
  let userAdministration: UserAdministrationService;
  let passwords: PasswordHasherService;
  const lookup = vi.fn().mockResolvedValue({
    countryCode: 'US',
    region: 'California',
    city: 'Mountain View',
  });

  beforeAll(async () => {
    container = await startPostgresTestContainer();
    dataSource = createTestDataSource(container.getConnectionUri());
    await dataSource.initialize();
    await dataSource.runMigrations();

    passwords = new PasswordHasherService();
    sessionRepository = new SessionRepository(
      dataSource,
      dataSource.getRepository(LoginSessionEntity),
    );
    sessions = new SessionsService(
      sessionRepository,
      new SessionClientInfoService(),
      new SessionClientIpService(),
      { lookup } as unknown as IpGeolocationProvider,
      {
        touchIntervalSeconds: 1,
        retentionDays: 1,
        cleanupIntervalSeconds: 86_400,
      },
    );
    users = new UsersService(new UserRepository(dataSource), passwords, {
      cookieSecure: false,
      jwt: {
        secret: 'integration-jwt-secret-at-least-thirty-two-bytes',
        issuer: 'issuer',
        audience: 'audience',
        accessTokenSeconds: 600,
      },
      refresh: { tokenSeconds: 600, familySeconds: 3_600 },
      temporaryPasswordSeconds: 60,
      mfa: {
        encryptionKeys: ['integration-mfa-key-at-least-thirty-two-bytes'],
        issuer: 'FL Capital',
        window: 1,
        maxAttempts: 5,
        lockoutSeconds: 900,
      },
      rateLimit: {
        signInPerMinute: 5,
        refreshPerMinute: 30,
        mfaSetupPerMinute: 10,
      },
    });
    userAdministration = new UserAdministrationService(
      new UserAdministrationRepository(dataSource),
      passwords,
      new CapabilityCheckerService(),
      sessionRepository,
      new MfaLifecycleRepository(dataSource),
      { emit: vi.fn() } as never,
      { temporaryPasswordSeconds: 60 } as never,
      new AuditWriter(
        new AuditEventRegistry(USER_AUDIT_DEFINITIONS),
        new AuditRepository(),
      ),
      new UserActivityRepository(dataSource),
    );
  });

  beforeEach(async () => {
    lookup.mockClear();
    await resetAuthDatabase(dataSource);
  });

  afterAll(async () => {
    if (dataSource?.isInitialized) {
      await dataSource.destroy();
    }
    await container?.stop();
  });

  async function createFamily(
    user: UserEntity,
    sessionUuid = randomUUID(),
  ): Promise<RefreshTokenFamilyEntity> {
    return dataSource.getRepository(RefreshTokenFamilyEntity).save({
      familyKey: randomUUID().replaceAll('-', ''),
      userId: user.userId,
      sessionUuid,
      expiresAt: new Date(Date.now() + 3_600_000),
      revokedAt: null,
      revokeReason: null,
      claims: {
        sid: sessionUuid,
        ver: user.authVersion,
        amr: ['pwd'],
      },
    });
  }

  function createCleanupService(): SessionCleanupService {
    return new SessionCleanupService(
      new SessionRetentionRepository(dataSource),
      new MfaFailureRepository(
        dataSource,
        dataSource.getRepository(MfaFailureEntity),
      ),
      {
        touchIntervalSeconds: 1,
        retentionDays: 1,
        cleanupIntervalSeconds: 86_400,
      },
    );
  }

  it('creates, authenticates, displays, touches, and revokes an owned session', async () => {
    const user = await createTestUser(dataSource);
    const sessionUuid = randomUUID();
    const family = await createFamily(user, sessionUuid);
    const userAgent = USER_AGENT;

    const created = await sessions.create(sessionUuid, user, ['pwd'], {
      ipAddress: '8.8.8.8',
      userAgent,
    });

    expect(created).toMatchObject({
      sessionUuid,
      userId: user.userId,
      refreshTokenFamilyId: family.refreshTokenFamilyId,
      authVersion: 1,
      signInIp: '8.8.8.8',
      lastIp: '8.8.8.8',
      signInCountryCode: 'US',
      lastCountryCode: 'US',
      lastRegion: 'California',
      lastCity: 'Mountain View',
      authenticationMethods: ['pwd'],
    });
    expect(created.lastBrowserName).toBe('Chrome');
    expect(lookup).toHaveBeenCalledWith('8.8.8.8');
    await expect(
      dataSource.getRepository(LoginSessionActivityEntity).find({
        where: { loginSessionId: created.loginSessionId },
      }),
    ).resolves.toEqual([
      expect.objectContaining({
        activityType: 'sign_in',
        ipAddress: '8.8.8.8',
      }),
    ]);
    await expect(
      dataSource.getRepository(UserEntity).findOneByOrFail({
        userId: user.userId,
      }),
    ).resolves.toMatchObject({ lastSignedInAt: expect.any(Date) });

    await dataSource
      .getRepository(LoginSessionEntity)
      .update(created.loginSessionId, {
        lastSeenAt: new Date(Date.now() - 5_000),
      });
    const principal = await sessions.authenticate(
      user.userId,
      sessionUuid,
      user.authVersion,
      { ipAddress: '1.1.1.1', userAgent },
    );
    expect(principal).toEqual({
      userId: user.userId,
      email: user.email,
      role: {
        roleId: user.role.roleId,
        code: 'user',
        name: 'User',
      },
      sessionUuid,
      authenticationMethods: ['pwd'],
      mfaEnrollmentRequired: true,
    });
    expect(lookup).toHaveBeenCalledWith('1.1.1.1');
    await expect(
      dataSource.getRepository(LoginSessionActivityEntity).find({
        where: { loginSessionId: created.loginSessionId },
        order: { loginSessionActivityId: 'ASC' },
      }),
    ).resolves.toEqual([
      expect.objectContaining({
        activityType: 'sign_in',
        ipAddress: '8.8.8.8',
      }),
      expect.objectContaining({ activityType: 'access', ipAddress: '1.1.1.1' }),
    ]);

    await sessions.authenticate(
      user.userId,
      sessionUuid,
      user.authVersion,
      { ipAddress: '1.1.1.1', userAgent },
      'refresh',
    );
    expect(await sessions.list(user.userId, sessionUuid)).toEqual([
      expect.objectContaining({
        id: sessionUuid,
        current: true,
        ipAddress: '1.1.1.1',
        location: {
          countryCode: 'US',
          region: 'California',
          city: 'Mountain View',
        },
        client: expect.objectContaining({
          browser: expect.stringMatching(/^Chrome /),
        }),
        authenticationMethods: ['pwd'],
      }),
    ]);

    await sessions.revokeOwned(user.userId, sessionUuid);
    expect(
      await sessions.authenticate(user.userId, sessionUuid, 1, {}),
    ).toBeNull();
    const revokedFamily = await dataSource
      .getRepository(RefreshTokenFamilyEntity)
      .findOneByOrFail({ sessionUuid });
    const revokedSession = await dataSource
      .getRepository(LoginSessionEntity)
      .findOneByOrFail({ sessionUuid });
    expect(revokedFamily).toMatchObject({ revokeReason: 'user_sign_out' });
    expect(revokedSession).toMatchObject({ revokeReason: 'user_sign_out' });
    expect(revokedSession.revokedAt).toEqual(revokedFamily.revokedAt);
    await expect(
      sessions.revokeOwned(user.userId, sessionUuid),
    ).rejects.toMatchObject({ kind: 'not_found' });
  });

  it('retains US to UK to US history and deduplicates concurrent metadata', async () => {
    const user = await createTestUser(dataSource);
    const sessionUuid = randomUUID();
    await createFamily(user, sessionUuid);
    lookup
      .mockResolvedValueOnce({ countryCode: 'US', region: null, city: null })
      .mockResolvedValueOnce({ countryCode: 'GB', region: null, city: null })
      .mockResolvedValueOnce({ countryCode: 'US', region: null, city: null });

    const session = await sessions.create(sessionUuid, user, ['pwd'], {
      ipAddress: '8.8.8.8',
      userAgent: USER_AGENT,
    });
    await sessions.authenticate(user.userId, sessionUuid, user.authVersion, {
      ipAddress: '1.1.1.1',
      userAgent: USER_AGENT,
    });
    await sessions.authenticate(user.userId, sessionUuid, user.authVersion, {
      ipAddress: '8.8.8.8',
      userAgent: USER_AGENT,
    });

    const history = await dataSource
      .getRepository(LoginSessionActivityEntity)
      .find({
        where: { loginSessionId: session.loginSessionId },
        order: { loginSessionActivityId: 'ASC' },
      });
    expect(history.map((entry) => entry.countryCode)).toEqual([
      'US',
      'GB',
      'US',
    ]);

    lookup.mockResolvedValue({ countryCode: 'AU', region: null, city: null });
    await Promise.all(
      Array.from({ length: 5 }, () =>
        sessions.authenticate(user.userId, sessionUuid, user.authVersion, {
          ipAddress: '9.9.9.9',
          userAgent: USER_AGENT,
        }),
      ),
    );
    const concurrentEntries = await dataSource
      .getRepository(LoginSessionActivityEntity)
      .count({ where: { loginSessionId: session.loginSessionId } });
    expect(concurrentEntries).toBe(4);
  });

  it('soft-deletes an expired aggregate once with one timestamp under concurrent cleanup', async () => {
    const user = await createTestUser(dataSource);
    const sessionUuid = randomUUID();
    const family = await createFamily(user, sessionUuid);
    const session = await sessions.create(sessionUuid, user, ['pwd'], {});
    await dataSource.getRepository(RefreshTokenEntity).insert({
      tokenHash: 'cleanup-token-hash',
      refreshTokenFamilyId: family.refreshTokenFamilyId,
      expiresAt: new Date(Date.now() - 100_000),
      usedAt: null,
    });
    await dataSource.getRepository(MfaFailureEntity).insert({
      userId: user.userId,
      failedAt: new Date(Date.now() - 2 * 86_400_000),
    });
    await dataSource
      .getRepository(RefreshTokenFamilyEntity)
      .update(family.refreshTokenFamilyId, {
        revokedAt: new Date(Date.now() - 2 * 86_400_000),
        revokeReason: 'token_revoked',
      });
    const cleanup = createCleanupService();
    const results = await Promise.all([cleanup.run(), cleanup.run()]);
    expect(
      results.reduce(
        (total, result) => total + result.sessionAggregatesSoftDeleted,
        0,
      ),
    ).toBe(1);
    expect(
      results.reduce(
        (total, result) => total + result.mfaFailuresSoftDeleted,
        0,
      ),
    ).toBe(1);
    expect(
      await dataSource
        .getRepository(RefreshTokenFamilyEntity)
        .findOneBy({ refreshTokenFamilyId: family.refreshTokenFamilyId }),
    ).toBeNull();
    expect(
      await dataSource.getRepository(LoginSessionEntity).findOneBy({
        loginSessionId: session.loginSessionId,
      }),
    ).toBeNull();
    expect(
      await dataSource.getRepository(LoginSessionActivityEntity).findOneBy({
        loginSessionId: session.loginSessionId,
      }),
    ).toBeNull();

    const [retainedFamily, retainedSession, retainedToken, retainedActivity] =
      await Promise.all([
        dataSource.getRepository(RefreshTokenFamilyEntity).findOne({
          where: { refreshTokenFamilyId: family.refreshTokenFamilyId },
          withDeleted: true,
        }),
        dataSource.getRepository(LoginSessionEntity).findOne({
          where: { loginSessionId: session.loginSessionId },
          withDeleted: true,
        }),
        dataSource.getRepository(RefreshTokenEntity).findOne({
          where: { tokenHash: 'cleanup-token-hash' },
          withDeleted: true,
        }),
        dataSource.getRepository(LoginSessionActivityEntity).findOne({
          where: { loginSessionId: session.loginSessionId },
          withDeleted: true,
        }),
      ]);
    const aggregateDeletedAt = retainedFamily?.deletedAt;
    expect(aggregateDeletedAt).toEqual(expect.any(Date));
    expect(retainedSession?.deletedAt).toEqual(aggregateDeletedAt);
    expect(retainedToken?.deletedAt).toEqual(aggregateDeletedAt);
    expect(retainedActivity?.deletedAt).toEqual(aggregateDeletedAt);

    await expect(cleanup.run()).resolves.toEqual({
      sessionAggregatesSoftDeleted: 0,
      mfaFailuresSoftDeleted: 0,
    });
    const repeated = await dataSource
      .getRepository(LoginSessionEntity)
      .findOne({
        where: { loginSessionId: session.loginSessionId },
        withDeleted: true,
      });
    expect(repeated?.deletedAt).toEqual(aggregateDeletedAt);
  });

  it('rolls back every aggregate marker when retention cleanup fails', async () => {
    const user = await createTestUser(dataSource);
    const sessionUuid = randomUUID();
    const family = await createFamily(user, sessionUuid);
    const session = await sessions.create(sessionUuid, user, ['pwd'], {});
    await dataSource.getRepository(RefreshTokenEntity).insert({
      tokenHash: 'rollback-token-hash',
      refreshTokenFamilyId: family.refreshTokenFamilyId,
      expiresAt: new Date(Date.now() - 100_000),
      usedAt: null,
    });
    await dataSource
      .getRepository(RefreshTokenFamilyEntity)
      .update(family.refreshTokenFamilyId, {
        revokedAt: new Date(Date.now() - 2 * 86_400_000),
        revokeReason: 'token_revoked',
      });
    await dataSource.query(`
      CREATE FUNCTION auth.reject_session_soft_deletion()
      RETURNS trigger
      LANGUAGE plpgsql
      AS $$
      BEGIN
        IF OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL THEN
          RAISE EXCEPTION 'forced session soft-deletion failure';
        END IF;
        RETURN NEW;
      END;
      $$
    `);
    await dataSource.query(`
      CREATE TRIGGER reject_session_soft_deletion
      BEFORE UPDATE ON auth.login_session
      FOR EACH ROW EXECUTE FUNCTION auth.reject_session_soft_deletion()
    `);

    try {
      await expect(createCleanupService().run()).rejects.toThrow(
        'forced session soft-deletion failure',
      );
    } finally {
      await dataSource.query(
        'DROP TRIGGER reject_session_soft_deletion ON auth.login_session',
      );
      await dataSource.query(
        'DROP FUNCTION auth.reject_session_soft_deletion()',
      );
    }

    const [retainedFamily, retainedSession, retainedToken, retainedActivity] =
      await Promise.all([
        dataSource.getRepository(RefreshTokenFamilyEntity).findOne({
          where: { refreshTokenFamilyId: family.refreshTokenFamilyId },
          withDeleted: true,
        }),
        dataSource.getRepository(LoginSessionEntity).findOne({
          where: { loginSessionId: session.loginSessionId },
          withDeleted: true,
        }),
        dataSource.getRepository(RefreshTokenEntity).findOne({
          where: { tokenHash: 'rollback-token-hash' },
          withDeleted: true,
        }),
        dataSource.getRepository(LoginSessionActivityEntity).findOne({
          where: { loginSessionId: session.loginSessionId },
          withDeleted: true,
        }),
      ]);
    expect([
      retainedFamily?.deletedAt,
      retainedSession?.deletedAt,
      retainedToken?.deletedAt,
      retainedActivity?.deletedAt,
    ]).toEqual([null, null, null, null]);
  });

  it('enforces native session enums and canonical authentication methods', async () => {
    const user = await createTestUser(dataSource);
    const sessionUuid = randomUUID();
    await createFamily(user, sessionUuid);
    const session = await sessions.create(sessionUuid, user, ['pwd'], {});

    await expect(
      dataSource.query(
        `INSERT INTO auth.login_session_activity
           (login_session_id, occurred_at, activity_type)
         VALUES ($1, now(), 'unexpected')`,
        [session.loginSessionId],
      ),
    ).rejects.toMatchObject({ code: '22P02' });
    await expect(
      dataSource.query(
        `INSERT INTO auth.login_session_activity
           (login_session_id, occurred_at, activity_type)
         VALUES (2147483647, now(), 'access')`,
      ),
    ).rejects.toMatchObject({ code: '23503' });
    await expect(
      dataSource.query(
        `UPDATE auth.login_session
            SET last_device_type = 'watch'
          WHERE login_session_id = $1`,
        [session.loginSessionId],
      ),
    ).rejects.toMatchObject({ code: '22P02' });
    await expect(
      dataSource.query(
        `UPDATE auth.login_session
            SET authentication_methods =
              ARRAY['mfa', 'pwd']::auth.authentication_method[]
          WHERE login_session_id = $1`,
        [session.loginSessionId],
      ),
    ).rejects.toMatchObject({ code: '23514' });
  });

  it('serializes competing family and account revocation without mismatched state', async () => {
    const user = await createTestUser(dataSource);
    const sessionUuid = randomUUID();
    const family = await createFamily(user, sessionUuid);
    await sessions.create(sessionUuid, user, ['pwd'], {});

    await Promise.all([
      sessionRepository.revokeFamily(
        family.familyKey,
        new Date(),
        'token_revoked',
      ),
      sessionRepository.revokeAllForUser(user.userId, new Date(), 'mfa_change'),
    ]);

    const [revokedFamily, revokedSession] = await Promise.all([
      dataSource
        .getRepository(RefreshTokenFamilyEntity)
        .findOneByOrFail({ refreshTokenFamilyId: family.refreshTokenFamilyId }),
      dataSource
        .getRepository(LoginSessionEntity)
        .findOneByOrFail({ sessionUuid }),
    ]);
    expect(revokedFamily.revokedAt).toBeInstanceOf(Date);
    expect(revokedSession.revokedAt).toEqual(revokedFamily.revokedAt);
    expect(revokedSession.revokeReason).toBe(revokedFamily.revokeReason);
  });

  it('fails closed when the account changes before or after session creation', async () => {
    const user = await createTestUser(dataSource);
    const rejectedSessionUuid = randomUUID();
    await createFamily(user, rejectedSessionUuid);
    await dataSource.getRepository(UserEntity).update(user.userId, {
      status: 'disabled',
    });

    await expect(
      sessions.create(rejectedSessionUuid, user, ['pwd'], {}),
    ).rejects.toMatchObject({ kind: 'forbidden' });

    await dataSource.getRepository(UserEntity).update(user.userId, {
      status: 'active',
    });
    const acceptedSessionUuid = randomUUID();
    await createFamily(user, acceptedSessionUuid);
    await sessions.create(acceptedSessionUuid, user, ['pwd'], {});

    await users.incrementAuthVersion(user.userId);
    expect(
      await sessions.authenticate(user.userId, acceptedSessionUuid, 1, {}),
    ).toBeNull();
    await sessions.revokeAll(user.userId, 'password_change');
    expect(await sessions.list(user.userId, acceptedSessionUuid)).toEqual([]);
  });

  it('allows exactly one concurrent temporary-password completion', async () => {
    const temporaryHash = await passwords.hash(CURRENT_PASSWORD);
    const user = await createTestUser(dataSource, {
      email: 'temporary@example.com',
      passwordHash: temporaryHash,
      mustChangePassword: true,
      temporaryPasswordExpiresAt: new Date(Date.now() + 60_000),
    });

    const attempts = await Promise.allSettled([
      users.completeTemporaryPassword(
        user.email,
        CURRENT_PASSWORD,
        REPLACEMENT_PASSWORD,
      ),
      users.completeTemporaryPassword(
        user.email,
        CURRENT_PASSWORD,
        REPLACEMENT_PASSWORD,
      ),
    ]);

    expect(
      attempts.filter((attempt) => attempt.status === 'fulfilled'),
    ).toHaveLength(1);
    expect(
      attempts.filter((attempt) => attempt.status === 'rejected'),
    ).toHaveLength(1);
    const current = await users.findForSignIn(user.email);
    expect(current).toMatchObject({
      mustChangePassword: false,
      temporaryPasswordExpiresAt: null,
      authVersion: 2,
    });
    expect(
      await passwords.verify(current?.passwordHash, REPLACEMENT_PASSWORD),
    ).toBe(true);
    expect(
      await passwords.verify(current?.passwordHash, CURRENT_PASSWORD),
    ).toBe(false);
  });

  it('rejects expired temporary credentials', async () => {
    const temporaryHash = await passwords.hash(CURRENT_PASSWORD);
    const expired = await createTestUser(dataSource, {
      email: 'expired@example.com',
      passwordHash: temporaryHash,
      mustChangePassword: true,
      temporaryPasswordExpiresAt: new Date(Date.now() - 1_000),
    });

    await expect(
      users.completeTemporaryPassword(
        expired.email,
        CURRENT_PASSWORD,
        REPLACEMENT_PASSWORD,
      ),
    ).rejects.toMatchObject({ kind: 'unauthenticated' });
  });

  it('reauthorizes administrator writes from locked current role state', async () => {
    const administrator = await createTestUser(dataSource, {
      email: 'administrator@example.com',
      roleCode: 'administrator',
    });
    const target = await createTestUser(dataSource, {
      email: 'managed-user@example.com',
    });
    const sessionUuid = randomUUID();
    const family = await createFamily(target, sessionUuid);
    const session = await sessions.create(sessionUuid, target, ['pwd'], {});
    const userRole = await dataSource
      .getRepository(RoleEntity)
      .findOneByOrFail({
        code: 'user',
      });
    await dataSource
      .getRepository(UserEntity)
      .update(administrator.userId, { roleId: userRole.roleId });

    await expect(
      userAdministration.resetPassword(
        new AuditContextFactory().fromUser(
          { userId: administrator.userId, sessionUuid: randomUUID() },
          'session-integration',
        ),
        target.userId,
      ),
    ).rejects.toMatchObject({ kind: 'forbidden' });
    await expect(
      dataSource.getRepository(UserEntity).findOneByOrFail({
        userId: target.userId,
      }),
    ).resolves.toMatchObject({
      authVersion: 1,
      mustChangePassword: false,
    });
    await expect(
      dataSource.getRepository(RefreshTokenFamilyEntity).findOneByOrFail({
        refreshTokenFamilyId: family.refreshTokenFamilyId,
      }),
    ).resolves.toMatchObject({ revokedAt: null });

    const administratorRole = await dataSource
      .getRepository(RoleEntity)
      .findOneByOrFail({ code: 'administrator' });
    await dataSource
      .getRepository(UserEntity)
      .update(administrator.userId, { roleId: administratorRole.roleId });

    const reset = await userAdministration.resetPassword(
      new AuditContextFactory().fromUser(
        { userId: administrator.userId, sessionUuid: randomUUID() },
        'session-integration',
      ),
      target.userId,
    );
    const resetUser = await dataSource
      .getRepository(UserEntity)
      .createQueryBuilder('user')
      .addSelect('user.passwordHash')
      .where('user.user_id = :userId', { userId: target.userId })
      .getOneOrFail();
    expect(resetUser).toMatchObject({
      authVersion: 2,
      mustChangePassword: true,
      temporaryPasswordExpiresAt: expect.any(Date),
    });
    expect(
      await passwords.verify(resetUser.passwordHash, reset.temporaryPassword),
    ).toBe(true);
    await expect(
      dataSource.getRepository(RefreshTokenFamilyEntity).findOneByOrFail({
        refreshTokenFamilyId: family.refreshTokenFamilyId,
      }),
    ).resolves.toMatchObject({
      revokedAt: expect.any(Date),
      revokeReason: 'password_reset',
    });
    await expect(
      dataSource.getRepository(LoginSessionEntity).findOneByOrFail({
        loginSessionId: session.loginSessionId,
      }),
    ).resolves.toMatchObject({
      revokedAt: expect.any(Date),
      revokeReason: 'password_reset',
    });
  });
});
