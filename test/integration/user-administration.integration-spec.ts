import { ApplicationError } from '../../src/errors/application-error.js';
import { presentHttpError } from '../../src/errors/http-error.js';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { MfaLifecycleRepository } from '../../src/auth/repository/mfa-lifecycle.repository.js';
import { PasswordHasherService } from '../../src/auth/service/password-hasher.service.js';
import { CapabilityCheckerService } from '../../src/authorization/service/capability-checker.service.js';
import { LoginSessionEntity } from '../../src/sessions/entity/login-session.entity.js';
import { SessionRepository } from '../../src/sessions/repository/session.repository.js';
import { ListUsersQueryDto } from '../../src/users/dto/list-users-query.dto.js';
import { AuditEventEntity } from '../../src/audit/entity/audit-event.entity.js';
import { AuditWriter } from '../../src/audit/service/audit-writer.service.js';
import { AuditRepository } from '../../src/audit/repository/audit.repository.js';
import { AuditContextFactory } from '../../src/audit/service/audit-context.factory.js';
import { AuditEventRegistry } from '../../src/audit/audit-event.registry.js';
import { USER_AUDIT_DEFINITIONS } from '../../src/users/audit/user-audit.definitions.js';
import { UserActivityRepository } from '../../src/users/repository/user-activity.repository.js';
import { UserEntity } from '../../src/users/entity/user.entity.js';
import { RefreshTokenFamilyEntity } from '../../src/auth/entity/refresh-token-family.entity.js';
import { MfaAuthenticatorEntity } from '../../src/auth/entity/mfa-authenticator.entity.js';
import { MfaFailureEntity } from '../../src/auth/entity/mfa-failure.entity.js';
import { UserNameBackfillRepository } from '../../src/users/repository/user-name-backfill.repository.js';
import { UserAdministrationRepository } from '../../src/users/repository/user-administration.repository.js';
import { UserAdministrationService } from '../../src/users/service/user-administration.service.js';
import {
  startPostgresTestContainer,
  type StartedTestDatabase,
} from '../database/postgres-test-container.js';
import { resetAuthDatabase } from '../database/reset-auth-database.js';
import { createTestDataSource } from '../database/test-data-source.js';
import { createTestUser } from '../fixtures/user.fixture.js';

describe('user administration persistence', () => {
  let container: StartedTestDatabase;
  let dataSource: DataSource;
  let service: UserAdministrationService;
  let repository: UserAdministrationRepository;
  let audit: AuditWriter;
  const context = new AuditContextFactory();
  let administrator: UserEntity;
  const actorSessionUuid = randomUUID();

  beforeAll(async () => {
    container = await startPostgresTestContainer();
    dataSource = createTestDataSource(container.getConnectionUri());
    await dataSource.initialize();
    await dataSource.runMigrations();

    const sessions = new SessionRepository(
      dataSource,
      dataSource.getRepository(LoginSessionEntity),
    );
    repository = new UserAdministrationRepository(dataSource);
    audit = new AuditWriter(
      new AuditEventRegistry(USER_AUDIT_DEFINITIONS),
      new AuditRepository(),
    );
    service = new UserAdministrationService(
      repository,
      new PasswordHasherService(),
      new CapabilityCheckerService(),
      sessions,
      new MfaLifecycleRepository(dataSource),
      { emit: vi.fn() } as never,
      { temporaryPasswordSeconds: 60 } as never,
      audit,
      new UserActivityRepository(dataSource),
    );
  });

  beforeEach(async () => {
    vi.restoreAllMocks();
    await resetAuthDatabase(dataSource);
    administrator = await createTestUser(dataSource, {
      firstName: 'Анна',
      middleName: 'Администраторовна',
      lastName: 'Иванова',
      email: 'administrator@example.com',
      roleCode: 'administrator',
    });
  });

  afterAll(async () => {
    if (dataSource?.isInitialized) {
      await dataSource.destroy();
    }
    await container?.stop();
  });

  it('classifies a real concurrent email constraint at the user persistence boundary', async () => {
    const role = await repository.findAssignableRole(
      dataSource.manager,
      'user',
    );
    const input = {
      firstName: 'Test',
      middleName: 'Middle',
      lastName: 'User',
      email: 'raced@example.com',
      role: role!,
      passwordHash: 'synthetic-hash',
      temporaryPasswordExpiresAt: new Date(Date.now() + 60000),
    };
    const results = await Promise.allSettled([
      repository.createTemporaryUser(dataSource.manager, input),
      repository.createTemporaryUser(dataSource.manager, input),
    ]);
    expect(
      results.filter((result) => result.status === 'fulfilled'),
    ).toHaveLength(1);
    const failed = results.find((result) => result.status === 'rejected');
    expect(failed).toMatchObject({
      reason: {
        code: 'user_email_reserved',
        kind: 'conflict',
        issues: [{ field: 'email', code: 'already_exists' }],
      },
    });
  });

  it('does not disguise an unrelated audit unique failure as occupied email and rolls back provisioning', async () => {
    await dataSource.query(
      `CREATE FUNCTION audit.test_unrelated_unique() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.action='user.created' THEN RAISE EXCEPTION 'private audit collision' USING ERRCODE='23505', CONSTRAINT='unrelated_audit_unique'; END IF; RETURN NEW; END $$; CREATE TRIGGER test_unrelated_unique BEFORE INSERT ON audit.event FOR EACH ROW EXECUTE FUNCTION audit.test_unrelated_unique()`,
    );
    try {
      const email = 'audit-failure@example.com';
      let failure: unknown;
      try {
        await service.provision(
          context.fromUser(
            { userId: administrator.userId, sessionUuid: actorSessionUuid },
            'constraint-test',
          ),
          {
            firstName: 'Test',
            middleName: 'Middle',
            lastName: 'User',
            email,
            roleCode: 'user',
          },
        );
      } catch (error) {
        failure = error;
      }
      expect(failure).toBeDefined();
      expect(failure).not.toBeInstanceOf(ApplicationError);
      expect(presentHttpError(failure)).toEqual({
        statusCode: 500,
        errorCode: 'internal_error',
        issues: [],
      });
      expect(
        await dataSource.getRepository(UserEntity).existsBy({ email }),
      ).toBe(false);
      expect(await dataSource.getRepository(AuditEventEntity).count()).toBe(0);
    } finally {
      await dataSource.query(
        'DROP TRIGGER test_unrelated_unique ON audit.event; DROP FUNCTION audit.test_unrelated_unique()',
      );
    }
  });

  it('searches, sorts, filters, and preserves totals beyond the last page', async () => {
    const target = await createTestUser(dataSource, {
      firstName: 'Борис',
      middleName: 'Сергеевич',
      lastName: 'Петров',
      email: 'boris.petrov@example.com',
    });
    await createTestUser(dataSource, {
      firstName: 'Вера',
      middleName: 'Игоревна',
      lastName: 'Сидорова',
      email: 'vera.sidorova@example.com',
      status: 'disabled',
    });
    await createTestUser(dataSource, {
      firstName: 'Галина',
      middleName: 'Ильинична',
      lastName: 'Орлова',
      email: 'security-locked@example.com',
      status: 'locked',
    });

    const query = new ListUsersQueryDto();
    query.q = String(target.userId);
    query.role = 'user';
    query.status = 'active';
    query.sort = 'name';
    query.direction = 'desc';
    const page = await service.list(query);

    expect(page).toMatchObject({ total: 1, page: 1, pages: 1 });
    expect(page.items).toEqual([
      expect.objectContaining({
        userId: target.userId,
        firstName: 'Борис',
        middleName: 'Сергеевич',
        lastName: 'Петров',
        status: 'active',
      }),
    ]);

    const emptyPageQuery = new ListUsersQueryDto();
    emptyPageQuery.page = 99;
    emptyPageQuery.pageSize = 1;
    const emptyPage = await service.list(emptyPageQuery);
    expect(emptyPage.items).toEqual([]);
    expect(emptyPage.total).toBe(4);
    expect(emptyPage.pages).toBe(4);

    const blockedQuery = new ListUsersQueryDto();
    blockedQuery.status = 'blocked';
    const blockedPage = await service.list(blockedQuery);
    expect(blockedPage.total).toBe(2);
    expect(blockedPage.items.map((user) => user.status)).toEqual([
      'blocked',
      'blocked',
    ]);
  });

  it('blocks atomically and records the real actor, target, session, and reason', async () => {
    const target = await createTestUser(dataSource, {
      email: 'blocked.target@example.com',
      authVersion: 7,
    });

    const result = await service.block(
      context.fromUser(
        { userId: administrator.userId, sessionUuid: actorSessionUuid },
        'integration-test',
      ),
      target.userId,
      'Сотрудник больше не работает в компании',
    );

    expect(result.status).toBe('blocked');
    await expect(
      dataSource.getRepository(UserEntity).findOneByOrFail({
        userId: target.userId,
      }),
    ).resolves.toMatchObject({ status: 'disabled', authVersion: 8 });
    await expect(
      dataSource.getRepository(AuditEventEntity).find(),
    ).resolves.toEqual([
      expect.objectContaining({
        actorUserId: administrator.userId,
        resourceId: String(target.userId),
        actorSessionUuid,
        action: 'user.blocked',
        reason: 'Сотрудник больше не работает в компании',
      }),
    ]);
  });

  const actor = () =>
    context.fromUser(
      { userId: administrator.userId, sessionUuid: actorSessionUuid },
      'integration-test',
    );

  it('generates a fresh temporary password per reset and stores only its hash', async () => {
    const target = await createTestUser(dataSource);
    const first = await service.resetPassword(actor(), target.userId);
    const second = await service.resetPassword(actor(), target.userId);
    expect(first.temporaryPassword).not.toBe(second.temporaryPassword);
    const rows = await dataSource.query<
      Array<{
        password_hash: string;
        auth_version: number;
        must_change_password: boolean;
      }>
    >(
      'SELECT password_hash, auth_version, must_change_password FROM auth."user" WHERE user_id = $1',
      [target.userId],
    );
    const passwords = new PasswordHasherService();
    expect(rows[0]).toMatchObject({
      auth_version: target.authVersion + 2,
      must_change_password: true,
    });
    expect(
      await passwords.verify(rows[0]!.password_hash, second.temporaryPassword),
    ).toBe(true);
    expect(
      await passwords.verify(rows[0]!.password_hash, first.temporaryPassword),
    ).toBe(false);
    expect(JSON.stringify(await service.get(target.userId))).not.toContain(
      second.temporaryPassword,
    );
    const events = JSON.stringify(
      await dataSource.getRepository(AuditEventEntity).find(),
    );
    expect(events).not.toContain(first.temporaryPassword);
    expect(events).not.toContain(second.temporaryPassword);
    expect(events).not.toContain(rows[0]!.password_hash);
  });
  async function openSession(user: UserEntity) {
    const sessionUuid = randomUUID();
    const expiresAt = new Date(Date.now() + 3_600_000);
    const family = await dataSource
      .getRepository(RefreshTokenFamilyEntity)
      .save({
        userId: user.userId,
        sessionUuid,
        familyKey: randomUUID(),
        expiresAt,
        claims: {
          sid: sessionUuid,
          ver: user.authVersion,
          amr: ['pwd', 'mfa'],
        },
      });
    return dataSource.getRepository(LoginSessionEntity).save({
      userId: user.userId,
      sessionUuid,
      refreshTokenFamilyId: family.refreshTokenFamilyId,
      authVersion: user.authVersion,
      authenticationMethods: ['pwd', 'mfa'],
      expiresAt,
      lastSeenAt: new Date(),
      createdAt: new Date(),
    });
  }

  it.each(['firstName', 'middleName', 'lastName', 'email'] as const)(
    'searches literal %s and escapes user wildcards',
    async (field) => {
      const target = await createTestUser(dataSource, {
        firstName: 'Борис',
        middleName: 'Сергеевич',
        lastName: 'Петров',
        email: 'literal_name@example.com',
      });
      const query = new ListUsersQueryDto();
      query.q = target[field];
      expect(
        (await service.list(query)).items.map((user) => user.userId),
      ).toEqual([target.userId]);
      query.q = '%';
      expect((await service.list(query)).total).toBe(0);
      query.q = '_';
      expect(
        (await service.list(query)).items.map((user) => user.userId),
      ).toEqual([target.userId]);
      query.q = '9999999999999999999999999999';
      expect((await service.list(query)).items).toEqual([]);
    },
  );

  it('projects MFA, filters combinations, reserves deleted emails, and excludes deleted users', async () => {
    const target = await createTestUser(dataSource);
    await dataSource.getRepository(MfaAuthenticatorEntity).save({
      userId: target.userId,
      secret: 'synthetic-encrypted-secret',
      confirmed: true,
    });
    const query = Object.assign(new ListUsersQueryDto(), {
      role: 'user',
      status: 'active',
      mfaState: 'enrolled',
    });
    expect((await service.list(query)).items).toEqual([
      expect.objectContaining({ userId: target.userId, mfaState: 'enrolled' }),
    ]);
    await dataSource.getRepository(UserEntity).softDelete(target.userId);
    expect((await service.list(query)).total).toBe(0);
    await expect(service.get(target.userId)).rejects.toThrow('user_not_found');
    await expect(
      service.provision(actor(), {
        firstName: 'A',
        middleName: 'B',
        lastName: 'C',
        email: target.email,
        roleCode: 'user',
      }),
    ).rejects.toMatchObject({ code: 'user_email_reserved' });
  });

  it.each(['name', 'role', 'status', 'mfa', 'lastSignIn', 'userId'] as const)(
    'paginates %s deterministically in both directions',
    async (sort) => {
      for (let i = 0; i < 5; i++)
        await createTestUser(dataSource, {
          firstName: 'Same',
          middleName: 'Same',
          lastName: 'Same',
        });
      for (const direction of ['asc', 'desc'] as const) {
        const query = Object.assign(new ListUsersQueryDto(), {
          sort,
          direction,
          pageSize: 2,
        });
        const expected = await service.list(
          Object.assign(new ListUsersQueryDto(), query, { pageSize: 100 }),
        );
        const ids: number[] = [];
        for (let page = 1; page <= 3; page++)
          ids.push(
            ...(
              await service.list(
                Object.assign(new ListUsersQueryDto(), query, { page }),
              )
            ).items.map((user) => user.userId),
          );
        expect(ids).toEqual(expected.items.map((user) => user.userId));
        expect(new Set(ids).size).toBe(6);
      }
    },
  );

  it('rejects competing edits of one version without overwriting the winner', async () => {
    const target = await createTestUser(dataSource);
    const competitor = await createTestUser(dataSource, {
      roleCode: 'administrator',
    });
    const input = {
      firstName: 'Updated',
      middleName: target.middleName,
      lastName: target.lastName,
      email: target.email,
      roleCode: 'user' as const,
      expectedUpdatedAt: target.updatedAt.toISOString(),
    };
    const outcomes = await Promise.allSettled([
      service.update(actor(), target.userId, input),
      service.update(
        context.fromUser(
          { userId: competitor.userId, sessionUuid: randomUUID() },
          'integration-race',
        ),
        target.userId,
        { ...input, firstName: 'Other' },
      ),
    ]);
    expect(
      outcomes.filter((result) => result.status === 'fulfilled'),
    ).toHaveLength(1);
    expect(
      outcomes.filter((result) => result.status === 'rejected'),
    ).toHaveLength(1);
    expect(await dataSource.getRepository(AuditEventEntity).count()).toBe(1);
  });

  it('filters every role/status/MFA combination without cross-category leakage', async () => {
    const records = [
      {
        userId: administrator.userId,
        role: 'administrator',
        status: 'active',
        mfaState: 'enrollment_required',
      },
    ];
    for (const role of ['administrator', 'user'] as const)
      for (const status of ['active', 'blocked'] as const)
        for (const mfaState of ['enrolled', 'enrollment_required'] as const) {
          const user = await createTestUser(dataSource, {
            roleCode: role,
            status: status === 'blocked' ? 'disabled' : 'active',
          });
          if (mfaState === 'enrolled')
            await dataSource.getRepository(MfaAuthenticatorEntity).save({
              userId: user.userId,
              secret: 'synthetic-secret',
              confirmed: true,
            });
          records.push({ userId: user.userId, role, status, mfaState });
        }
    for (const role of ['administrator', 'user'] as const)
      for (const status of ['active', 'blocked'] as const)
        for (const mfaState of ['enrolled', 'enrollment_required'] as const) {
          const result = await service.list(
            Object.assign(new ListUsersQueryDto(), { role, status, mfaState }),
          );
          const expected = records
            .filter(
              (record) =>
                record.role === role &&
                record.status === status &&
                record.mfaState === mfaState,
            )
            .map((record) => record.userId)
            .sort((a, b) => a - b);
          expect(
            result.items.map((user) => user.userId).sort((a, b) => a - b),
          ).toEqual(expected);
          expect(result.total).toBe(expected.length);
        }
  });

  it.each(['block', 'demote'] as const)(
    'serializes simultaneous cross-administrator %s and keeps an active administrator',
    async (action) => {
      const other = await createTestUser(dataSource, {
        roleCode: 'administrator',
      });
      const apply = (actingUser: UserEntity, target: UserEntity) =>
        action === 'block'
          ? service.block(
              context.fromUser(
                { userId: actingUser.userId, sessionUuid: randomUUID() },
                'integration-race',
              ),
              target.userId,
              'Reviewed suspension',
            )
          : service.update(
              context.fromUser(
                { userId: actingUser.userId, sessionUuid: randomUUID() },
                'integration-race',
              ),
              target.userId,
              {
                firstName: target.firstName,
                middleName: target.middleName,
                lastName: target.lastName,
                email: target.email,
                roleCode: 'user',
                expectedUpdatedAt: target.updatedAt.toISOString(),
              },
            );
      const results = await Promise.allSettled([
        apply(administrator, other),
        apply(other, administrator),
      ]);
      expect(
        results.filter((result) => result.status === 'fulfilled'),
      ).toHaveLength(1);
      expect(
        await dataSource
          .getRepository(UserEntity)
          .countBy({ roleId: administrator.roleId, status: 'active' }),
      ).toBe(1);
      expect(await dataSource.getRepository(AuditEventEntity).count()).toBe(1);
    },
  );

  it.each(['block', 'resetPassword', 'resetMfa', 'update'] as const)(
    'rolls back all %s changes when audit insertion fails',
    async (operation) => {
      const target = await createTestUser(dataSource);
      const session = await openSession(target);
      const failures = dataSource.getRepository(MfaFailureEntity);
      const failure = await failures.save({ userId: target.userId });
      const beforeHash = await dataSource.query(
        'SELECT password_hash FROM auth."user" WHERE user_id = $1',
        [target.userId],
      );
      const authenticator = await dataSource
        .getRepository(MfaAuthenticatorEntity)
        .save({
          userId: target.userId,
          secret: 'synthetic-encrypted-secret',
          confirmed: true,
        });
      vi.spyOn(audit, 'append').mockRejectedValueOnce(
        new Error('simulated audit write failure'),
      );
      const promise =
        operation === 'update'
          ? service.update(actor(), target.userId, {
              firstName: 'Changed',
              middleName: target.middleName,
              lastName: target.lastName,
              email: 'changed@example.com',
              roleCode: 'administrator',
              expectedUpdatedAt: target.updatedAt.toISOString(),
            })
          : service[operation](actor(), target.userId, 'Reviewed reason');
      await expect(promise).rejects.toThrow('simulated audit');
      expect(
        await dataSource
          .getRepository(UserEntity)
          .findOneByOrFail({ userId: target.userId }),
      ).toMatchObject({
        status: 'active',
        firstName: target.firstName,
        email: target.email,
        roleId: target.roleId,
        authVersion: target.authVersion,
        mustChangePassword: false,
      });
      expect(
        await dataSource
          .getRepository(LoginSessionEntity)
          .findOneByOrFail({ loginSessionId: session.loginSessionId }),
      ).toMatchObject({ revokedAt: null });
      expect(
        await dataSource
          .getRepository(RefreshTokenFamilyEntity)
          .findOneByOrFail({
            refreshTokenFamilyId: session.refreshTokenFamilyId,
          }),
      ).toMatchObject({ revokedAt: null });
      expect(
        await dataSource.getRepository(MfaAuthenticatorEntity).findOneByOrFail({
          mfaAuthenticatorId: authenticator.mfaAuthenticatorId,
        }),
      ).toMatchObject({
        secret: 'synthetic-encrypted-secret',
        confirmed: true,
      });
      expect(await dataSource.getRepository(AuditEventEntity).count()).toBe(0);
      expect(
        await failures.findOneBy({ mfaFailureId: failure.mfaFailureId }),
      ).not.toBeNull();
      expect(
        await dataSource.query(
          'SELECT password_hash FROM auth."user" WHERE user_id = $1',
          [target.userId],
        ),
      ).toEqual(beforeHash);
    },
  );

  it('retires and scrubs MFA and failures, revokes sessions, and records the reason atomically', async () => {
    const target = await createTestUser(dataSource);
    const session = await openSession(target);
    const authenticator = await dataSource
      .getRepository(MfaAuthenticatorEntity)
      .save({
        userId: target.userId,
        secret: 'synthetic-encrypted-secret',
        pendingSecret: 'synthetic-pending-secret',
        confirmed: true,
      });
    const failure = await dataSource
      .getRepository(MfaFailureEntity)
      .save({ userId: target.userId });
    await service.resetMfa(
      actor(),
      target.userId,
      'Verified replacement device',
    );
    expect(
      await dataSource.getRepository(MfaAuthenticatorEntity).findOne({
        withDeleted: true,
        where: { mfaAuthenticatorId: authenticator.mfaAuthenticatorId },
      }),
    ).toMatchObject({
      secret: null,
      pendingSecret: null,
      confirmed: false,
      deletedAt: expect.any(Date),
    });
    expect(
      await dataSource.getRepository(MfaFailureEntity).findOne({
        withDeleted: true,
        where: { mfaFailureId: failure.mfaFailureId },
      }),
    ).toMatchObject({ deletedAt: expect.any(Date) });
    expect(await service.get(target.userId)).toMatchObject({
      mfaState: 'enrollment_required',
    });
    expect(
      await dataSource
        .getRepository(LoginSessionEntity)
        .findOneByOrFail({ loginSessionId: session.loginSessionId }),
    ).toMatchObject({ revokedAt: expect.any(Date) });
    expect(
      (await service.activity(target.userId, undefined, 10)).items[0],
    ).toMatchObject({
      source: 'audit',
      actorUserId: administrator.userId,
      subjectUserId: target.userId,
      reason: 'Verified replacement device',
      type: 'user.mfa_reset',
    });
  });

  it.each([false, true])(
    'computes MFA confirmed=%s independently from status',
    async (confirmed) => {
      const target = await createTestUser(dataSource, { status: 'disabled' });
      await dataSource
        .getRepository(MfaAuthenticatorEntity)
        .save({ userId: target.userId, secret: 'synthetic-secret', confirmed });
      expect(await service.get(target.userId)).toMatchObject({
        status: 'blocked',
        mfaState: confirmed ? 'enrolled' : 'enrollment_required',
      });
      const query = Object.assign(new ListUsersQueryDto(), {
        role: 'user',
        status: 'blocked',
        mfaState: confirmed ? 'enrolled' : 'enrollment_required',
      });
      expect(
        (await service.list(query)).items.map((user) => user.userId),
      ).toEqual([target.userId]);
    },
  );

  it('preserves security-locked state and records no administrator unlock event', async () => {
    const target = await createTestUser(dataSource, { status: 'locked' });
    const failure = await dataSource
      .getRepository(MfaFailureEntity)
      .save({ userId: target.userId });
    await expect(
      service.unblock(actor(), target.userId, 'Reviewed access request'),
    ).rejects.toThrow('user_security_locked');
    expect(
      (
        await dataSource
          .getRepository(UserEntity)
          .findOneByOrFail({ userId: target.userId })
      ).status,
    ).toBe('locked');
    expect(
      await dataSource
        .getRepository(MfaFailureEntity)
        .findOneBy({ mfaFailureId: failure.mfaFailureId }),
    ).not.toBeNull();
    expect(await dataSource.getRepository(AuditEventEntity).count()).toBe(0);
  });

  it('persists role changes together with an allowlisted role_changed event', async () => {
    const target = await createTestUser(dataSource);
    await service.update(actor(), target.userId, {
      firstName: target.firstName,
      middleName: target.middleName,
      lastName: target.lastName,
      email: target.email,
      roleCode: 'administrator',
      expectedUpdatedAt: target.updatedAt.toISOString(),
    });
    expect((await service.get(target.userId)).role).toBe('administrator');
    expect(
      (await service.activity(target.userId, undefined, 10)).items,
    ).toEqual([
      expect.objectContaining({
        type: 'user.role_changed',
        actorUserId: administrator.userId,
        subjectUserId: target.userId,
        details: {
          previousRole: 'user',
          newRole: 'administrator',
          changedFields: ['role'],
        },
      }),
    ]);
  });

  it('merges more than 100 equal-time events without duplicates and retains deleted actor attribution', async () => {
    const target = await createTestUser(dataSource);
    const session = await openSession(target);
    const time = new Date('2026-01-01T00:00:00Z');
    await dataSource.getRepository(AuditEventEntity).insert(
      Array.from({ length: 105 }, () => ({
        actorUserId: administrator.userId,
        resourceId: String(target.userId),
        actorSessionUuid,
        action: 'user.mfa_reset',
        payloadVersion: 1,
        resourceType: 'user',
        actorKind: 'user' as const,
        actorId: String(administrator.userId),
        effectiveUserId: administrator.userId,
        requestId: 'history-seed',
        reason: 'Lost phone reviewed',
        occurredAt: time,
      })),
    );
    // Real submillisecond observations must not disappear when the cursor uses JS millisecond precision.
    await dataSource.query(
      `INSERT INTO auth.login_session_activity(login_session_id, occurred_at, activity_type)
      SELECT $1, $2::timestamptz + sequence * interval '1 microsecond', 'access'
      FROM generate_series(1,105) sequence`,
      [session.loginSessionId, time],
    );
    await dataSource.getRepository(UserEntity).softDelete(administrator.userId);
    const ids: string[] = [];
    let cursor: string | undefined;
    do {
      const page = await service.activity(target.userId, cursor, 17);
      for (const item of page.items) {
        expect(item.subjectUserId).toBe(target.userId);
        if (item.source === 'audit')
          expect(item).toMatchObject({
            actorUserId: administrator.userId,
            effectiveUserId: administrator.userId,
            actorDisplayName: null,
            effectiveDisplayName: null,
            reason: 'Lost phone reviewed',
          });
        else expect(item).toMatchObject({ actorUserId: null, reason: null });
        ids.push(item.id);
      }
      cursor = page.nextCursor ?? undefined;
    } while (cursor);
    expect(ids).toHaveLength(210);
    expect(new Set(ids).size).toBe(210);
    await expect(
      service.activity(target.userId, 'invalid', 10),
    ).rejects.toThrow('user_activity_cursor_invalid');
  });

  it('paginates more than 100 sessions and revokes only a target-owned session', async () => {
    const target = await createTestUser(dataSource);
    const sessions = new SessionRepository(
      dataSource,
      dataSource.getRepository(LoginSessionEntity),
    );
    const created: LoginSessionEntity[] = [];
    for (let i = 0; i < 105; i++) created.push(await openSession(target));
    const otherSession = await openSession(administrator);
    const [last, total] = await sessions.findPageForAdministrator(
      target.userId,
      'all',
      6,
      20,
    );
    expect(total).toBe(105);
    expect(last).toHaveLength(5);
    await expect(
      service.revokeSession(actor(), target.userId, otherSession.sessionUuid),
    ).rejects.toThrow('session_not_found');
    await service.revokeSession(
      actor(),
      target.userId,
      created[0]!.sessionUuid,
    );
    expect(
      (
        await sessions.findPageForAdministrator(target.userId, 'active', 1, 100)
      )[1],
    ).toBe(104);
    await dataSource
      .getRepository(LoginSessionEntity)
      .update(created[1]!.loginSessionId, {
        expiresAt: new Date(Date.now() - 1000),
      });
    expect(
      (
        await sessions.findPageForAdministrator(target.userId, 'active', 1, 100)
      )[1],
    ).toBe(103);
    expect(
      (
        await sessions.findPageForAdministrator(target.userId, 'ended', 1, 100)
      )[1],
    ).toBe(2);
    expect(
      (
        await dataSource
          .getRepository(LoginSessionEntity)
          .findOneByOrFail({ sessionUuid: otherSession.sessionUuid })
      ).revokedAt,
    ).toBeNull();
    expect(await dataSource.getRepository(AuditEventEntity).find()).toEqual([
      expect.objectContaining({
        action: 'user.session_revoked',
        actorUserId: administrator.userId,
        resourceId: String(target.userId),
      }),
    ]);
  });

  it('backfills verified names in dry-run/apply modes, includes deleted accounts, and rejects stale batches atomically', async () => {
    const target = await createTestUser(dataSource);
    const retained = await createTestUser(dataSource);
    await dataSource.getRepository(UserEntity).softDelete(retained.userId);
    const backfill = new UserNameBackfillRepository(dataSource);
    const mapping = [target, retained].map((user) => ({
      userId: user.userId,
      expectedUpdatedAt: user.updatedAt.toISOString(),
      firstName: 'Verified',
      middleName: 'Verified',
      lastName: 'Verified',
    }));
    // Soft deletion updates updatedAt: read the retained version explicitly.
    const retainedVersion = await dataSource
      .getRepository(UserEntity)
      .findOne({ where: { userId: retained.userId }, withDeleted: true });
    mapping[1]!.expectedUpdatedAt = retainedVersion!.updatedAt.toISOString();
    expect(
      await backfill.applyVerifiedNamesIncludingDeleted(mapping, false),
    ).toEqual({ checked: 2, changed: 2 });
    expect(
      (
        await dataSource
          .getRepository(UserEntity)
          .findOneByOrFail({ userId: target.userId })
      ).firstName,
    ).toBe(target.firstName);
    await expect(
      backfill.applyVerifiedNamesIncludingDeleted(
        [
          mapping[0]!,
          { ...mapping[1]!, expectedUpdatedAt: '2000-01-01T00:00:00Z' },
        ],
        true,
      ),
    ).rejects.toThrow('version conflict');
    expect(
      (
        await dataSource
          .getRepository(UserEntity)
          .findOneByOrFail({ userId: target.userId })
      ).firstName,
    ).toBe(target.firstName);
    expect(
      await backfill.applyVerifiedNamesIncludingDeleted(mapping, true),
    ).toEqual({ checked: 2, changed: 2 });
    expect(
      await backfill.applyVerifiedNamesIncludingDeleted(mapping, true),
    ).toEqual({ checked: 2, changed: 0 });
    expect(await backfill.countInvalidNamesIncludingDeleted()).toBe(0);
  });
});
