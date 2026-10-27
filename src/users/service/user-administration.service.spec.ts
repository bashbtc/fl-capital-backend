import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { Capability } from '../../authorization/capability.js';
import { RoleCode } from '../../authorization/role-code.js';
import { UserAdministrationService } from './user-administration.service.js';

const MANAGER = {} as EntityManager;
const ADMINISTRATOR = {
  userId: 1,
  status: 'active',
  role: { roleId: 1, code: RoleCode.Administrator },
} as const;
const USER = {
  userId: 2,
  email: 'user@example.com',
  status: 'active',
  authVersion: 3,
  role: { roleId: 2, code: RoleCode.User },
} as const;
const ROLE = {
  roleId: 2,
  code: RoleCode.User,
  name: 'User',
} as const;

describe('UserAdministrationService', () => {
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

    const result = await fixture.service.provision(
      ADMINISTRATOR.userId,
      ' New.User@Example.com ',
      RoleCode.User,
    );

    expect(fixture.capabilities.roleAllows).toHaveBeenCalledWith(
      RoleCode.Administrator,
      Capability.UserProvision,
    );
    expect(fixture.repository.emailIsReserved).toHaveBeenCalledWith(
      MANAGER,
      'new.user@example.com',
    );
    expect(result).toMatchObject({
      user: { email: 'new.user@example.com', role: ROLE },
      temporaryPassword: expect.stringMatching(/^[A-Za-z0-9_-]{24}$/),
    });
  });

  it('rejects a reserved email without attempting an insert', async () => {
    const fixture = createFixture();
    fixture.repository.lockUsers.mockResolvedValue([ADMINISTRATOR]);
    fixture.repository.findAssignableRole.mockResolvedValue(ROLE);
    fixture.repository.emailIsReserved.mockResolvedValue(true);

    await expect(
      fixture.service.provision(
        ADMINISTRATOR.userId,
        USER.email,
        RoleCode.User,
      ),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(fixture.repository.createTemporaryUser).not.toHaveBeenCalled();
  });

  it('rejects an unknown assignable role before checking the email', async () => {
    const fixture = createFixture();
    fixture.repository.lockUsers.mockResolvedValue([ADMINISTRATOR]);
    fixture.repository.findAssignableRole.mockResolvedValue(null);

    await expect(
      fixture.service.provision(
        ADMINISTRATOR.userId,
        USER.email,
        RoleCode.User,
      ),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(fixture.repository.emailIsReserved).not.toHaveBeenCalled();
    expect(fixture.repository.createTemporaryUser).not.toHaveBeenCalled();
  });

  it('maps a concurrent duplicate insert to the public conflict response', async () => {
    const fixture = createFixture();
    fixture.repository.lockUsers.mockResolvedValue([ADMINISTRATOR]);
    fixture.repository.findAssignableRole.mockResolvedValue(ROLE);
    fixture.repository.createTemporaryUser.mockRejectedValue({
      code: '23505',
    });

    await expect(
      fixture.service.provision(
        ADMINISTRATOR.userId,
        USER.email,
        RoleCode.User,
      ),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('does not disguise a non-unique insert failure', async () => {
    const fixture = createFixture();
    const databaseError = new Error('connection lost');
    fixture.repository.lockUsers.mockResolvedValue([ADMINISTRATOR]);
    fixture.repository.findAssignableRole.mockResolvedValue(ROLE);
    fixture.repository.createTemporaryUser.mockRejectedValue(databaseError);

    await expect(
      fixture.service.provision(
        ADMINISTRATOR.userId,
        USER.email,
        RoleCode.User,
      ),
    ).rejects.toBe(databaseError);
  });

  it('resets a password and revokes sessions in the same transaction', async () => {
    const fixture = createFixture();
    fixture.repository.lockUsers.mockResolvedValue([ADMINISTRATOR, USER]);
    fixture.repository.replaceWithTemporaryPassword.mockResolvedValue({
      ...USER,
      temporaryPasswordExpiresAt: new Date('2027-01-01T00:00:00Z'),
    });

    const result = await fixture.service.resetPassword(
      ADMINISTRATOR.userId,
      USER.userId,
    );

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

    await fixture.service.resetMfa(ADMINISTRATOR.userId, USER.userId);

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
      fixture.service.resetMfa(ADMINISTRATOR.userId, USER.userId),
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
        fixture.service.resetPassword(ADMINISTRATOR.userId, USER.userId),
      ).rejects.toBeInstanceOf(ForbiddenException);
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
      fixture.service.resetMfa(ADMINISTRATOR.userId, 404),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(
      fixture.mfaLifecycle.retireAndInvalidateLockedUser,
    ).not.toHaveBeenCalled();
  });

  it('does not mutate or revoke sessions for a missing password-reset target', async () => {
    const fixture = createFixture();
    fixture.repository.lockUsers.mockResolvedValue([ADMINISTRATOR]);

    await expect(
      fixture.service.resetPassword(ADMINISTRATOR.userId, 404),
    ).rejects.toBeInstanceOf(NotFoundException);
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
    replaceWithTemporaryPassword: vi.fn(),
  };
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
  );

  return {
    service,
    repository,
    capabilities,
    sessions,
    mfaLifecycle,
    authenticationEvents,
  };
}
