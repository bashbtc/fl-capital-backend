import { UserError } from '../users.errors.js';
import { AuditContextFactory } from '../../audit/service/audit-context.factory.js';
import type { EntityManager } from 'typeorm';
import { Capability } from '../../authorization/capability.js';
import { RoleCode } from '../../authorization/role-code.js';
import { UserAdministrationService } from './user-administration.service.js';

const MANAGER = {} as EntityManager;
const ACTOR = new AuditContextFactory().fromUser(
  {
    userId: 1,
    sessionUuid: '8a56ff84-62c8-4075-bad7-201b022a6991',
  },
  'unit-request',
);
const ADMINISTRATOR = {
  userId: ACTOR.userId,
  firstName: 'Admin',
  middleName: 'Test',
  lastName: 'User',
  email: 'administrator@example.com',
  status: 'active',
  authVersion: 1,
  updatedAt: new Date('2026-01-01T00:00:00Z'),
  role: { roleId: 1, code: RoleCode.Administrator },
} as const;
const USER = {
  userId: 2,
  firstName: 'Managed',
  middleName: 'Test',
  lastName: 'User',
  email: 'user@example.com',
  status: 'active',
  authVersion: 3,
  createdAt: new Date('2026-01-01T00:00:00Z'),
  updatedAt: new Date('2026-01-01T00:00:00Z'),
  lastSignedInAt: null,
  mustChangePassword: false,
  role: { roleId: 2, code: RoleCode.User },
} as const;
const ROLE = {
  roleId: 2,
  code: RoleCode.User,
  name: 'User',
} as const;
const CREATE_INPUT = {
  firstName: USER.firstName,
  middleName: USER.middleName,
  lastName: USER.lastName,
  email: USER.email,
  roleCode: RoleCode.User,
};

describe('UserAdministrationService', () => {
  it('round-trips activity cursors without exposing internal cursor fields', async () => {
    const fixture = createFixture();
    fixture.repository.findManagedUser.mockResolvedValue(USER);
    const time = new Date('2026-01-01T00:00:00Z');
    const row = (id: number) => ({
      id: `audit:019535d9-3df7-79fb-b466-${String(id).padStart(12, '0')}`,
      occurredAt: time,
      type: 'user.created',
      source: 'audit',
      actorUserId: 1,
      subjectUserId: USER.userId,
      reason: null,
      sessionUuid: null,
      details: null,
      cursor: {
        at: time.toISOString(),
        source: 'audit',
        id: `019535d9-3df7-79fb-b466-${String(id).padStart(12, '0')}`,
      },
    });
    fixture.activity.findActivity
      .mockResolvedValueOnce([row(2), row(1)])
      .mockResolvedValueOnce([]);
    const page = await fixture.service.activity(USER.userId, undefined, 1);
    expect(page.items[0]).not.toHaveProperty('cursor');
    expect(page.nextCursor).toEqual(expect.any(String));
    await fixture.service.activity(USER.userId, page.nextCursor!, 1);
    expect(fixture.activity.findActivity).toHaveBeenLastCalledWith(
      USER.userId,
      {
        at: time.toISOString(),
        source: 'audit',
        id: '019535d9-3df7-79fb-b466-000000000002',
      },
      2,
    );
  });

  it.each([
    'invalid',
    Buffer.from(
      JSON.stringify({ occurredAt: 'bad', sourceOrder: 1, sourceId: 1 }),
    ).toString('base64url'),
    Buffer.from(
      JSON.stringify({ occurredAt: '2026-01-01', sourceOrder: 3, sourceId: 0 }),
    ).toString('base64url'),
  ])('rejects malformed activity cursors before querying', async (cursor) => {
    const fixture = createFixture();
    fixture.repository.findManagedUser.mockResolvedValue(USER);
    await expect(
      fixture.service.activity(USER.userId, cursor, 20),
    ).rejects.toThrow('user_activity_cursor_invalid');
    expect(fixture.activity.findActivity).not.toHaveBeenCalled();
  });
  it.each(['block', 'resetPassword', 'resetMfa'] as const)(
    'rejects self %s without persistence',
    async (operation) => {
      const fixture = createFixture();
      await expect(
        fixture.service[operation](ACTOR, ACTOR.userId, 'Valid reason'),
      ).rejects.toMatchObject({ kind: 'forbidden' });
      expect(fixture.repository.lockUsers).not.toHaveBeenCalled();
      expect(fixture.audit.append).not.toHaveBeenCalled();
    },
  );

  it('rejects stale edits with a stable public error code', async () => {
    const fixture = createFixture();
    fixture.repository.lockUsers.mockResolvedValue([ADMINISTRATOR, USER]);
    await expect(
      fixture.service.update(ACTOR, USER.userId, {
        ...CREATE_INPUT,
        expectedUpdatedAt: '2025-01-01T00:00:00Z',
      }),
    ).rejects.toMatchObject({ code: 'user_profile_stale' });
    expect(fixture.repository.updateLockedProfile).not.toHaveBeenCalled();
  });

  it.each(['block', 'demote'] as const)(
    'protects the final administrator from %s',
    async (action) => {
      const fixture = createFixture();
      const target = { ...USER, role: ADMINISTRATOR.role };
      fixture.repository.lockUsers.mockResolvedValue([ADMINISTRATOR, target]);
      fixture.repository.findAssignableRole.mockResolvedValue(ROLE);
      fixture.repository.countOtherActiveAdministrators.mockResolvedValue(0);
      const operation =
        action === 'block'
          ? fixture.service.block(ACTOR, USER.userId, 'Valid reason')
          : fixture.service.update(ACTOR, USER.userId, {
              ...CREATE_INPUT,
              expectedUpdatedAt: USER.updatedAt.toISOString(),
            });
      await expect(operation).rejects.toMatchObject({ kind: 'conflict' });
      expect(fixture.audit.append).not.toHaveBeenCalled();
      expect(fixture.repository.setLockedStatus).not.toHaveBeenCalled();
      expect(fixture.repository.updateLockedProfile).not.toHaveBeenCalled();
    },
  );

  it('does not clear a security lock through administrator unblock', async () => {
    const fixture = createFixture();
    fixture.repository.lockUsers.mockResolvedValue([
      ADMINISTRATOR,
      { ...USER, status: 'locked' },
    ]);
    await expect(
      fixture.service.unblock(ACTOR, USER.userId, 'Valid reason'),
    ).rejects.toMatchObject({ kind: 'conflict' });
    expect(fixture.repository.setLockedStatus).not.toHaveBeenCalled();
  });

  it('rejects self-demotion before writing changes', async () => {
    const fixture = createFixture();
    fixture.repository.lockUsers.mockResolvedValue([ADMINISTRATOR]);
    fixture.repository.findAssignableRole.mockResolvedValue(ROLE);
    await expect(
      fixture.service.update(ACTOR, ACTOR.userId, {
        ...CREATE_INPUT,
        expectedUpdatedAt: ADMINISTRATOR.updatedAt.toISOString(),
      }),
    ).rejects.toMatchObject({ kind: 'forbidden' });
    expect(fixture.repository.updateLockedProfile).not.toHaveBeenCalled();
  });
  it('provisions a user after reauthorizing the locked actor', async () => {
    const fixture = createFixture();
    fixture.repository.lockUsers.mockResolvedValue([ADMINISTRATOR]);
    fixture.repository.findAssignableRole.mockResolvedValue(ROLE);
    fixture.repository.createTemporaryUser.mockImplementation(
      async (_manager, input) => ({
        ...USER,
        email: input.email,
        role: input.role,
        passwordHash: input.passwordHash,
        temporaryPasswordExpiresAt: input.temporaryPasswordExpiresAt,
      }),
    );
    fixture.repository.findManagedUser.mockResolvedValue({
      ...USER,
      email: 'new.user@example.com',
      role: RoleCode.User,
      status: 'active',
      mfaState: 'enrollment_required',
    });

    const result = await fixture.service.provision(ACTOR, {
      ...CREATE_INPUT,
      email: ' New.User@Example.com ',
    });

    expect(fixture.capabilities.roleAllows).toHaveBeenCalledWith(
      RoleCode.Administrator,
      Capability.UserProvision,
    );
    expect(fixture.repository.emailIsReserved).toHaveBeenCalledWith(
      MANAGER,
      'new.user@example.com',
    );
    expect(result).toMatchObject({
      user: { email: 'new.user@example.com', role: RoleCode.User },
      temporaryPassword: expect.stringMatching(/^[A-Za-z0-9_-]{24}$/),
    });
  });

  it('rejects a reserved email without attempting an insert', async () => {
    const fixture = createFixture();
    fixture.repository.lockUsers.mockResolvedValue([ADMINISTRATOR]);
    fixture.repository.findAssignableRole.mockResolvedValue(ROLE);
    fixture.repository.emailIsReserved.mockResolvedValue(true);

    await expect(
      fixture.service.provision(ACTOR, CREATE_INPUT),
    ).rejects.toMatchObject({ kind: 'conflict' });
    expect(fixture.repository.createTemporaryUser).not.toHaveBeenCalled();
  });

  it('rejects an unknown assignable role before checking the email', async () => {
    const fixture = createFixture();
    fixture.repository.lockUsers.mockResolvedValue([ADMINISTRATOR]);
    fixture.repository.findAssignableRole.mockResolvedValue(null);

    await expect(
      fixture.service.provision(ACTOR, CREATE_INPUT),
    ).rejects.toMatchObject({ kind: 'not_found' });
    expect(fixture.repository.emailIsReserved).not.toHaveBeenCalled();
    expect(fixture.repository.createTemporaryUser).not.toHaveBeenCalled();
  });

  it('preserves a concurrent email conflict classified by its repository', async () => {
    const fixture = createFixture();
    fixture.repository.lockUsers.mockResolvedValue([ADMINISTRATOR]);
    fixture.repository.findAssignableRole.mockResolvedValue(ROLE);
    fixture.repository.createTemporaryUser.mockRejectedValue(
      new UserError('user_email_reserved'),
    );

    await expect(
      fixture.service.provision(ACTOR, CREATE_INPUT),
    ).rejects.toMatchObject({ kind: 'conflict' });
  });

  it('does not disguise a non-unique insert failure', async () => {
    const fixture = createFixture();
    const databaseError = new Error('connection lost');
    fixture.repository.lockUsers.mockResolvedValue([ADMINISTRATOR]);
    fixture.repository.findAssignableRole.mockResolvedValue(ROLE);
    fixture.repository.createTemporaryUser.mockRejectedValue(databaseError);

    await expect(fixture.service.provision(ACTOR, CREATE_INPUT)).rejects.toBe(
      databaseError,
    );
  });

  it('uses the dedicated capability and audit type for an administrator role change', async () => {
    const fixture = createFixture();
    const administratorRole = {
      roleId: 1,
      code: RoleCode.Administrator,
      name: 'Administrator',
    } as const;
    fixture.repository.lockUsers.mockResolvedValue([ADMINISTRATOR, USER]);
    fixture.repository.findAssignableRole.mockResolvedValue(administratorRole);
    fixture.repository.findManagedUser.mockResolvedValue({
      ...USER,
      role: RoleCode.Administrator,
      status: 'active',
      mfaState: 'enrollment_required',
    });

    await fixture.service.update(ACTOR, USER.userId, {
      ...CREATE_INPUT,
      roleCode: RoleCode.Administrator,
      expectedUpdatedAt: USER.updatedAt.toISOString(),
    });

    expect(fixture.capabilities.roleAllows).toHaveBeenCalledWith(
      RoleCode.Administrator,
      Capability.UserAssignAdministrator,
    );
    expect(fixture.audit.append).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'user.role_changed',
        details: {
          previousRole: 'user',
          newRole: 'administrator',
          changedFields: ['role'],
        },
      }),
      ACTOR,
      MANAGER,
    );
  });

  it('resets a password and revokes sessions in the same transaction', async () => {
    const fixture = createFixture();
    fixture.repository.lockUsers.mockResolvedValue([ADMINISTRATOR, USER]);
    fixture.repository.replaceWithTemporaryPassword.mockResolvedValue({
      ...USER,
      temporaryPasswordExpiresAt: new Date('2027-01-01T00:00:00Z'),
    });

    const result = await fixture.service.resetPassword(ACTOR, USER.userId);

    expect(fixture.capabilities.roleAllows).toHaveBeenCalledWith(
      RoleCode.Administrator,
      Capability.UserResetPassword,
    );
    expect(fixture.sessions.revokeAllForLockedUser).toHaveBeenCalledWith(
      MANAGER,
      USER.userId,
      expect.any(Date),
      'password_reset',
    );
    expect(result.temporaryPassword).toMatch(/^[A-Za-z0-9_-]{24}$/);
  });

  it('resets MFA transactionally and emits the event only after commit', async () => {
    const fixture = createFixture();
    fixture.repository.lockUsers.mockResolvedValue([ADMINISTRATOR, USER]);

    await fixture.service.resetMfa(ACTOR, USER.userId, 'Lost authenticator');

    expect(
      fixture.mfaLifecycle.retireAndInvalidateLockedUser,
    ).toHaveBeenCalledWith(MANAGER, USER.userId);
    expect(fixture.authenticationEvents.emit).toHaveBeenCalledWith({
      type: 'mfa-disabled',
      userId: String(USER.userId),
    });

    fixture.repository.withTransaction.mockRejectedValueOnce(
      new Error('commit failed'),
    );
    await expect(
      fixture.service.resetMfa(ACTOR, USER.userId, 'Lost authenticator'),
    ).rejects.toThrow('commit failed');
    expect(fixture.authenticationEvents.emit).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['missing', undefined],
    ['disabled', { ...ADMINISTRATOR, status: 'disabled' }],
    ['demoted', { ...ADMINISTRATOR, role: USER.role }],
  ])(
    'denies a %s actor using fresh transaction state',
    async (_label, actor) => {
      const fixture = createFixture();
      fixture.repository.lockUsers.mockResolvedValue(
        actor ? [actor, USER] : [USER],
      );
      if (actor?.role.code === RoleCode.User) {
        fixture.capabilities.roleAllows.mockReturnValue(false);
      }

      await expect(
        fixture.service.resetPassword(ACTOR, USER.userId),
      ).rejects.toMatchObject({ kind: 'forbidden' });
      expect(
        fixture.repository.replaceWithTemporaryPassword,
      ).not.toHaveBeenCalled();
      expect(fixture.sessions.revokeAllForLockedUser).not.toHaveBeenCalled();
    },
  );

  it('does not reveal a missing target until after actor authorization', async () => {
    const fixture = createFixture();
    fixture.repository.lockUsers.mockResolvedValue([ADMINISTRATOR]);

    await expect(
      fixture.service.resetMfa(ACTOR, 404, 'Lost authenticator'),
    ).rejects.toMatchObject({ kind: 'not_found' });
    expect(
      fixture.mfaLifecycle.retireAndInvalidateLockedUser,
    ).not.toHaveBeenCalled();
  });

  it('does not mutate or revoke sessions for a missing password-reset target', async () => {
    const fixture = createFixture();
    fixture.repository.lockUsers.mockResolvedValue([ADMINISTRATOR]);

    await expect(
      fixture.service.resetPassword(ACTOR, 404),
    ).rejects.toMatchObject({ kind: 'not_found' });
    expect(
      fixture.repository.replaceWithTemporaryPassword,
    ).not.toHaveBeenCalled();
    expect(fixture.sessions.revokeAllForLockedUser).not.toHaveBeenCalled();
  });
});

function createFixture() {
  const repository = {
    withTransaction: vi
      .fn()
      .mockImplementation(
        (operation: (manager: EntityManager) => Promise<unknown>) =>
          operation(MANAGER),
      ),
    lockUsers: vi.fn(),
    findAssignableRole: vi.fn(),
    emailIsReserved: vi.fn().mockResolvedValue(false),
    createTemporaryUser: vi.fn(),
    findManagedUser: vi.fn(),
    replaceWithTemporaryPassword: vi.fn(),
    lockAdministratorRoster: vi.fn(),
    countOtherActiveAdministrators: vi.fn().mockResolvedValue(1),
    updateLockedProfile: vi.fn(),
    setLockedStatus: vi.fn(),
  };
  const activity = { findActivity: vi.fn() };
  const audit = { append: vi.fn() };
  const passwords = { hash: vi.fn().mockResolvedValue('encoded-password') };
  const capabilities = { roleAllows: vi.fn().mockReturnValue(true) };
  const sessions = { revokeAllForLockedUser: vi.fn() };
  const mfaLifecycle = { retireAndInvalidateLockedUser: vi.fn() };
  const authenticationEvents = { emit: vi.fn() };
  const service = new UserAdministrationService(
    repository as never,
    passwords as never,
    capabilities as never,
    sessions as never,
    mfaLifecycle as never,
    authenticationEvents as never,
    { temporaryPasswordSeconds: 60 } as never,
    audit as never,
    activity as never,
  );

  return {
    service,
    repository,
    audit,
    activity,
    capabilities,
    sessions,
    mfaLifecycle,
    authenticationEvents,
  };
}
