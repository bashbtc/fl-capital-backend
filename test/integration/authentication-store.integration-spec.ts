import { createHash, randomUUID } from 'node:crypto';
import {
  AuthenticationStorage,
  type RefreshTokenRecord,
} from '@nestjs/authentication';
import { DataSource } from 'typeorm';
import { MfaAuthenticatorEntity } from '../../src/auth/entity/mfa-authenticator.entity.js';
import { MfaFailureEntity } from '../../src/auth/entity/mfa-failure.entity.js';
import { RefreshTokenFamilyEntity } from '../../src/auth/entity/refresh-token-family.entity.js';
import { RefreshTokenEntity } from '../../src/auth/entity/refresh-token.entity.js';
import { MfaAuthenticatorRepository } from '../../src/auth/repository/mfa-authenticator.repository.js';
import { MfaFailureRepository } from '../../src/auth/repository/mfa-failure.repository.js';
import { MfaLifecycleRepository } from '../../src/auth/repository/mfa-lifecycle.repository.js';
import { RefreshTokenRepository } from '../../src/auth/repository/refresh-token.repository.js';
import { TypeormAuthenticationStore } from '../../src/auth/store/typeorm-authentication.store.js';
import { LoginSessionEntity } from '../../src/sessions/entity/login-session.entity.js';
import { SessionRepository } from '../../src/sessions/repository/session.repository.js';
import { UserEntity } from '../../src/users/entity/user.entity.js';
import {
  startPostgresTestContainer,
  type StartedTestDatabase,
} from '../database/postgres-test-container.js';
import { resetAuthDatabase } from '../database/reset-auth-database.js';
import { createTestDataSource } from '../database/test-data-source.js';
import { createTestUser } from '../fixtures/user.fixture.js';

describe('TypeormAuthenticationStore', () => {
  let container: StartedTestDatabase;
  let dataSource: DataSource;

  beforeAll(async () => {
    container = await startPostgresTestContainer();
    dataSource = createTestDataSource(container.getConnectionUri());
    await dataSource.initialize();
    await dataSource.runMigrations();
  });

  beforeEach(async () => {
    await resetAuthDatabase(dataSource);
  });

  afterAll(async () => {
    if (dataSource?.isInitialized) {
      await dataSource.destroy();
    }
    await container?.stop();
  });

  function createStore(): TypeormAuthenticationStore {
    const storage = new AuthenticationStorage({
      contracts: ['refreshTokens', 'mfa'],
      allowInMemoryStorage: false,
    });
    const store = new TypeormAuthenticationStore(
      new RefreshTokenRepository(
        dataSource,
        dataSource.getRepository(RefreshTokenEntity),
        dataSource.getRepository(RefreshTokenFamilyEntity),
      ),
      new MfaAuthenticatorRepository(
        dataSource,
        dataSource.getRepository(MfaAuthenticatorEntity),
      ),
      new MfaFailureRepository(
        dataSource,
        dataSource.getRepository(MfaFailureEntity),
      ),
      new SessionRepository(
        dataSource,
        dataSource.getRepository(LoginSessionEntity),
      ),
      storage,
    );

    expect(storage.refreshTokens).toBe(store);
    expect(storage.mfa).toBe(store);
    return store;
  }

  function refreshRecord(
    userId: number,
    sessionUuid: string,
    opaqueToken: string,
    familyId = `family-${randomUUID()}`,
  ): RefreshTokenRecord {
    const now = Date.now();
    return {
      id: createHash('sha256').update(opaqueToken).digest('base64url'),
      familyId,
      userId: String(userId),
      createdAt: new Date(now),
      expiresAt: new Date(now + 60_000),
      familyExpiresAt: new Date(now + 3_600_000),
      claims: {
        sid: sessionUuid,
        ver: 1,
        amr: ['pwd'],
        auth_time: Math.floor(now / 1000),
      },
    };
  }

  async function attachSession(
    userId: number,
    sessionUuid: string,
  ): Promise<LoginSessionEntity> {
    const family = await dataSource
      .getRepository(RefreshTokenFamilyEntity)
      .findOneByOrFail({ sessionUuid });
    const now = new Date();
    return dataSource.getRepository(LoginSessionEntity).save({
      sessionUuid,
      userId,
      refreshTokenFamilyId: family.refreshTokenFamilyId,
      authVersion: 1,
      createdAt: now,
      lastSeenAt: now,
      lastRefreshedAt: null,
      expiresAt: family.expiresAt,
      revokedAt: null,
      revokeReason: null,
      signInIp: null,
      signInCountryCode: null,
      signInRegion: null,
      signInCity: null,
      lastIp: null,
      lastIpChangedAt: null,
      lastUserAgent: null,
      lastBrowserName: null,
      lastBrowserVersion: null,
      lastOsName: null,
      lastOsVersion: null,
      lastDeviceType: null,
      lastCountryCode: null,
      lastRegion: null,
      lastCity: null,
      authenticationMethods: ['pwd'],
    });
  }

  it('persists refresh families and consumes a token exactly once under concurrency', async () => {
    const user = await createTestUser(dataSource);
    const store = createStore();
    const sessionUuid = randomUUID();
    const opaqueToken = 'opaque-refresh-token';
    const record = refreshRecord(user.userId, sessionUuid, opaqueToken);

    await store.saveRefreshToken(record);

    expect(await store.getRefreshToken(record.id)).toEqual(record);
    expect(await store.contextForOpaqueToken(opaqueToken)).toEqual({
      sessionUuid,
      familyExpiresAt: record.familyExpiresAt,
      claims: record.claims,
    });
    expect(await store.contextForOpaqueToken('unknown')).toBeNull();

    const usedAt = new Date();
    const results = await Promise.all(
      Array.from({ length: 8 }, () =>
        store.markRefreshTokenUsed(record.id, usedAt),
      ),
    );

    expect(results.filter(Boolean)).toHaveLength(1);
    expect((await store.getRefreshToken(record.id))?.usedAt).toEqual(usedAt);
    expect(await store.markRefreshTokenUsed('unknown', usedAt)).toBe(false);
  });

  it('enforces family invariants and couples family revocation to its session', async () => {
    const user = await createTestUser(dataSource);
    const store = createStore();
    const sessionUuid = randomUUID();
    const familyId = `family-${randomUUID()}`;
    const record = refreshRecord(
      user.userId,
      sessionUuid,
      'first-token',
      familyId,
    );

    await store.saveRefreshToken(record);
    expect(await store.isRefreshTokenFamilyRevoked(familyId)).toBe(true);
    expect(await store.sessionContextForOpaqueToken('first-token')).toBeNull();
    await attachSession(user.userId, sessionUuid);
    expect(await store.isRefreshTokenFamilyRevoked(familyId)).toBe(false);
    expect(await store.sessionContextForOpaqueToken('first-token')).toEqual({
      sessionUuid,
      familyExpiresAt: record.familyExpiresAt,
      userId: user.userId,
      authenticationMethods: ['pwd'],
      claims: record.claims,
    });

    await expect(
      store.saveRefreshToken({
        ...refreshRecord(
          user.userId,
          randomUUID(),
          'mismatched-token',
          familyId,
        ),
        familyExpiresAt: record.familyExpiresAt,
      }),
    ).rejects.toThrow('Refresh-token family invariants do not match');

    await store.revokeRefreshTokenFamily(familyId);
    await store.revokeRefreshTokenFamily(familyId);

    expect(await store.isRefreshTokenFamilyRevoked(familyId)).toBe(true);
    await expect(
      dataSource.getRepository(LoginSessionEntity).findOneByOrFail({
        sessionUuid,
      }),
    ).resolves.toMatchObject({ revokeReason: 'token_revoked' });
  });

  it('revokes every current family for one user without affecting another user', async () => {
    const firstUser = await createTestUser(dataSource);
    const secondUser = await createTestUser(dataSource);
    const store = createStore();
    const firstSession = randomUUID();
    const secondSession = randomUUID();
    const first = refreshRecord(firstUser.userId, firstSession, 'first');
    const second = refreshRecord(secondUser.userId, secondSession, 'second');

    await store.saveRefreshToken(first);
    await store.saveRefreshToken(second);
    await attachSession(firstUser.userId, firstSession);
    await attachSession(secondUser.userId, secondSession);

    await store.revokeUserRefreshTokens('not-an-integer');
    await store.revokeUserRefreshTokens(String(firstUser.userId));

    expect(await store.isRefreshTokenFamilyRevoked(first.familyId)).toBe(true);
    expect(await store.isRefreshTokenFamilyRevoked(second.familyId)).toBe(
      false,
    );
  });

  it('atomically advances TOTP steps and tracks failures without recovery codes', async () => {
    const user = await createTestUser(dataSource);
    const store = createStore();
    const userId = String(user.userId);

    expect(await store.getTotp(userId)).toBeUndefined();
    expect(await store.claimTotpStep(userId, 100)).toBe(false);

    await store.saveTotp(userId, {
      secret: 'sealed-secret',
      confirmed: true,
    });
    const claims = await Promise.all(
      Array.from({ length: 6 }, () => store.claimTotpStep(userId, 100)),
    );
    expect(claims.filter(Boolean)).toHaveLength(1);

    await store.saveTotp(userId, {
      secret: 'replacement-secret',
      pendingSecret: 'pending-secret',
      confirmed: true,
      lastUsedStep: 50,
    });
    expect(await store.getTotp(userId)).toEqual({
      secret: 'replacement-secret',
      pendingSecret: 'pending-secret',
      confirmed: true,
      lastUsedStep: 100,
    });

    const now = Date.now();
    const failureCounts = await Promise.all(
      Array.from({ length: 4 }, () =>
        store.recordMfaFailure(userId, 60_000, now),
      ),
    );
    expect(Math.max(...failureCounts)).toBe(4);
    expect(await store.countMfaFailures(userId, 60_000, now)).toBe(4);
    await store.clearMfaFailures(userId);
    expect(await store.countMfaFailures(userId, 60_000, now)).toBe(0);
    const retainedFailures = await dataSource
      .getRepository(MfaFailureEntity)
      .find({ where: { userId: user.userId }, withDeleted: true });
    expect(retainedFailures).toHaveLength(4);
    expect(
      retainedFailures.every((failure) => failure.deletedAt instanceof Date),
    ).toBe(true);
    const firstRetainedFailure = retainedFailures[0]!;
    const originalDeletedAt = firstRetainedFailure.deletedAt;
    await expect(
      new MfaFailureRepository(
        dataSource,
        dataSource.getRepository(MfaFailureEntity),
      ).clearActiveForUser(user.userId),
    ).resolves.toBe(0);
    await expect(
      dataSource.getRepository(MfaFailureEntity).findOne({
        where: { mfaFailureId: firstRetainedFailure.mfaFailureId },
        withDeleted: true,
      }),
    ).resolves.toMatchObject({ deletedAt: originalDeletedAt });

    await expect(store.saveRecoveryCodes(userId, ['hash'])).rejects.toThrow(
      'MFA recovery codes are disabled',
    );
    await expect(store.saveRecoveryCodes(userId, [])).resolves.toBeUndefined();
    await expect(store.consumeRecoveryCode(userId, 'hash')).resolves.toBe(
      false,
    );
    await expect(store.countRecoveryCodes(userId)).resolves.toBe(0);

    await store.saveTotp(userId, null);
    expect(await store.getTotp(userId)).toBeUndefined();
  });

  it('retires MFA and invalidates credentials atomically while preserving history', async () => {
    const user = await createTestUser(dataSource);
    const store = createStore();
    const sessionUuid = randomUUID();
    const record = refreshRecord(user.userId, sessionUuid, 'mfa-token');
    await store.saveRefreshToken(record);
    const session = await attachSession(user.userId, sessionUuid);
    await store.saveTotp(String(user.userId), {
      secret: 'sealed-secret',
      pendingSecret: 'sealed-pending-secret',
      confirmed: true,
    });
    await store.recordMfaFailure(String(user.userId), 60_000, Date.now());
    const originalAuthenticator = await dataSource
      .getRepository(MfaAuthenticatorEntity)
      .findOneByOrFail({ userId: user.userId });

    await expect(
      new MfaLifecycleRepository(dataSource).retireAndInvalidateForUser(
        user.userId,
      ),
    ).resolves.toBe(true);

    const [updatedUser, family, revokedSession, authenticators, failures] =
      await Promise.all([
        dataSource.getRepository(UserEntity).findOneByOrFail({
          userId: user.userId,
        }),
        dataSource.getRepository(RefreshTokenFamilyEntity).findOneByOrFail({
          sessionUuid,
        }),
        dataSource.getRepository(LoginSessionEntity).findOneByOrFail({
          loginSessionId: session.loginSessionId,
        }),
        dataSource.getRepository(MfaAuthenticatorEntity).find({
          where: { userId: user.userId },
          withDeleted: true,
        }),
        dataSource.getRepository(MfaFailureEntity).find({
          where: { userId: user.userId },
          withDeleted: true,
        }),
      ]);
    expect(updatedUser).toMatchObject({ authVersion: 2 });
    expect(family).toMatchObject({ revokeReason: 'mfa_change' });
    expect(revokedSession).toMatchObject({ revokeReason: 'mfa_change' });
    expect(revokedSession.revokedAt).toEqual(family.revokedAt);
    expect(authenticators).toEqual([
      expect.objectContaining({
        mfaAuthenticatorId: originalAuthenticator.mfaAuthenticatorId,
        secret: null,
        pendingSecret: null,
        confirmed: false,
        deletedAt: family.revokedAt,
      }),
    ]);
    expect(failures).toEqual([
      expect.objectContaining({ deletedAt: family.revokedAt }),
    ]);
    expect(await store.getTotp(String(user.userId))).toBeUndefined();
    expect(
      await store.countMfaFailures(String(user.userId), 60_000, Date.now()),
    ).toBe(0);

    await store.saveTotp(String(user.userId), {
      secret: 'new-sealed-secret',
      confirmed: false,
    });
    const history = await dataSource
      .getRepository(MfaAuthenticatorEntity)
      .find({
        where: { userId: user.userId },
        withDeleted: true,
        order: { mfaAuthenticatorId: 'ASC' },
      });
    expect(history).toHaveLength(2);
    expect(history[1]).toMatchObject({
      secret: 'new-sealed-secret',
      deletedAt: null,
    });
    expect(history[1]?.mfaAuthenticatorId).not.toBe(
      originalAuthenticator.mfaAuthenticatorId,
    );
  });

  it('rolls back MFA retirement and session invalidation together', async () => {
    const user = await createTestUser(dataSource);
    const store = createStore();
    const sessionUuid = randomUUID();
    const record = refreshRecord(user.userId, sessionUuid, 'rollback-mfa');
    await store.saveRefreshToken(record);
    const session = await attachSession(user.userId, sessionUuid);
    await store.saveTotp(String(user.userId), {
      secret: 'sealed-secret',
      confirmed: true,
    });
    await store.recordMfaFailure(String(user.userId), 60_000, Date.now());
    await dataSource.query(`
      CREATE FUNCTION auth.reject_authenticator_soft_deletion()
      RETURNS trigger
      LANGUAGE plpgsql
      AS $$
      BEGIN
        IF OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL THEN
          RAISE EXCEPTION 'forced authenticator soft-deletion failure';
        END IF;
        RETURN NEW;
      END;
      $$
    `);
    await dataSource.query(`
      CREATE TRIGGER reject_authenticator_soft_deletion
      BEFORE UPDATE ON auth.mfa_authenticator
      FOR EACH ROW EXECUTE FUNCTION auth.reject_authenticator_soft_deletion()
    `);

    try {
      await expect(
        new MfaLifecycleRepository(dataSource).retireAndInvalidateForUser(
          user.userId,
        ),
      ).rejects.toThrow('forced authenticator soft-deletion failure');
    } finally {
      await dataSource.query(
        'DROP TRIGGER reject_authenticator_soft_deletion ON auth.mfa_authenticator',
      );
      await dataSource.query(
        'DROP FUNCTION auth.reject_authenticator_soft_deletion()',
      );
    }

    await expect(
      dataSource.getRepository(UserEntity).findOneByOrFail({
        userId: user.userId,
      }),
    ).resolves.toMatchObject({ authVersion: 1 });
    await expect(
      dataSource.getRepository(RefreshTokenFamilyEntity).findOneByOrFail({
        sessionUuid,
      }),
    ).resolves.toMatchObject({ revokedAt: null, revokeReason: null });
    await expect(
      dataSource.getRepository(LoginSessionEntity).findOneByOrFail({
        loginSessionId: session.loginSessionId,
      }),
    ).resolves.toMatchObject({ revokedAt: null, revokeReason: null });
    await expect(store.getTotp(String(user.userId))).resolves.toMatchObject({
      secret: 'sealed-secret',
      confirmed: true,
    });
    expect(
      await store.countMfaFailures(String(user.userId), 60_000, Date.now()),
    ).toBe(1);
  });

  it('excludes soft-deleted tokens, families, and users from refresh lookup', async () => {
    const user = await createTestUser(dataSource);
    const store = createStore();
    const first = refreshRecord(user.userId, randomUUID(), 'deleted-token');
    await store.saveRefreshToken(first);
    await dataSource
      .getRepository(RefreshTokenEntity)
      .softDelete({ tokenHash: first.id });
    await expect(store.getRefreshToken(first.id)).resolves.toBeUndefined();
    await expect(
      store.markRefreshTokenUsed(first.id, new Date()),
    ).resolves.toBe(false);

    const second = refreshRecord(user.userId, randomUUID(), 'deleted-family');
    await store.saveRefreshToken(second);
    await dataSource
      .getRepository(RefreshTokenFamilyEntity)
      .softDelete({ familyKey: second.familyId });
    await expect(store.getRefreshToken(second.id)).resolves.toBeUndefined();

    const third = refreshRecord(user.userId, randomUUID(), 'deleted-user');
    await store.saveRefreshToken(third);
    await dataSource.getRepository(UserEntity).softDelete({
      userId: user.userId,
    });
    await expect(store.getRefreshToken(third.id)).resolves.toBeUndefined();
  });

  it('keeps historical identities reserved and enforces scrubbed MFA history', async () => {
    const user = await createTestUser(dataSource, {
      email: 'reserved@example.com',
    });
    const store = createStore();
    await store.saveTotp(String(user.userId), {
      secret: 'sealed-secret',
      pendingSecret: 'sealed-pending',
      confirmed: true,
    });

    await expect(
      dataSource.query(
        `UPDATE auth.mfa_authenticator
            SET deleted_at = now()
          WHERE user_id = $1`,
        [user.userId],
      ),
    ).rejects.toMatchObject({ code: '23514' });
    await store.saveTotp(String(user.userId), null);
    await expect(
      dataSource.query(
        `UPDATE auth.mfa_authenticator
            SET secret = 'restored-secret'
          WHERE user_id = $1`,
        [user.userId],
      ),
    ).rejects.toMatchObject({ code: '23514' });

    await dataSource
      .getRepository(UserEntity)
      .softDelete({ userId: user.userId });
    await expect(
      createTestUser(dataSource, { email: 'reserved@example.com' }),
    ).rejects.toMatchObject({ code: '23505' });
  });
});
