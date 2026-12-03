import type { EntityManager } from 'typeorm';
import { AuditContextFactory } from '../../audit/service/audit-context.factory.js';
import type { AuditWriter } from '../../audit/service/audit-writer.service.js';
import type { RegisteredAuthConfig } from '../../auth/auth.config.js';
import type { PasswordHasherService } from '../../auth/service/password-hasher.service.js';
import type { UserEntity } from '../entity/user.entity.js';
import type { UserAdministrationRepository } from '../repository/user-administration.repository.js';
import { AdministratorBootstrapService } from './administrator-bootstrap.service.js';

const MANAGER = {} as EntityManager;
const PENDING = {
  userId: 2,
  email: 'administrator@example.com',
  role: { code: 'administrator' },
  status: 'active',
  mustChangePassword: true,
  lastSignedInAt: null,
};

describe('AdministratorBootstrapService', () => {
  it('reissues a random temporary credential and records a trusted service actor in the same transaction', async () => {
    const fixture = createFixture();
    const before = Date.now();
    const result = await fixture.service.reissuePendingPassword(
      ' ADMINISTRATOR@example.com ',
    );
    expect(result.temporaryPassword).toMatch(/^[A-Za-z0-9_-]{32}$/u);
    expect(fixture.passwords.hash).toHaveBeenCalledWith(
      result.temporaryPassword,
    );
    expect(fixture.repository.lockBootstrapUser).toHaveBeenCalledWith(
      MANAGER,
      PENDING.email,
    );
    const expiry = fixture.repository.replaceWithTemporaryPassword.mock
      .calls[0]![3] as Date;
    expect(expiry.getTime()).toBeGreaterThanOrEqual(before + 120_000);
    expect(fixture.audit.append).toHaveBeenCalledWith(
      {
        action: 'user.password_reset',
        payloadVersion: 1,
        resourceId: '2',
        reason: 'Reissue unused administrator bootstrap password',
        details: {},
      },
      expect.objectContaining({
        actorKind: 'service',
        actorId: 'administrator-bootstrap-cli',
        userId: null,
        sessionUuid: null,
      }),
      MANAGER,
    );
  });

  it.each([
    null,
    { ...PENDING, role: { code: 'user' } },
    { ...PENDING, status: 'disabled' },
    { ...PENDING, status: 'locked' },
    { ...PENDING, mustChangePassword: false },
    { ...PENDING, lastSignedInAt: new Date() },
  ])(
    'refuses an account that is not an unused pending administrator: %j',
    async (user) => {
      const fixture = createFixture();
      fixture.repository.lockBootstrapUser.mockResolvedValue(user);
      await expect(
        fixture.service.reissuePendingPassword(PENDING.email),
      ).rejects.toMatchObject({ kind: 'conflict' });
      expect(
        fixture.repository.replaceWithTemporaryPassword,
      ).not.toHaveBeenCalled();
      expect(fixture.audit.append).not.toHaveBeenCalled();
    },
  );

  it('refuses any sign-in or MFA history even when the current password is temporary', async () => {
    const fixture = createFixture();
    fixture.repository.hasBootstrapAuthenticationHistory.mockResolvedValue(
      true,
    );
    await expect(
      fixture.service.reissuePendingPassword(PENDING.email),
    ).rejects.toMatchObject({ kind: 'conflict' });
    expect(
      fixture.repository.replaceWithTemporaryPassword,
    ).not.toHaveBeenCalled();
  });

  it('propagates audit failure to the business transaction', async () => {
    const fixture = createFixture();
    const failure = new Error('Journal unavailable');
    fixture.audit.append.mockRejectedValue(failure);
    await expect(
      fixture.service.reissuePendingPassword(PENDING.email),
    ).rejects.toBe(failure);
  });
});

function createFixture() {
  const repository = {
    withTransaction: vi.fn(
      async (operation: (manager: EntityManager) => Promise<unknown>) =>
        operation(MANAGER),
    ),
    lockBootstrapUser: vi.fn().mockResolvedValue({ ...PENDING }),
    hasBootstrapAuthenticationHistory: vi.fn().mockResolvedValue(false),
    replaceWithTemporaryPassword: vi.fn(
      async (
        _manager: EntityManager,
        user: UserEntity,
        _hash: string,
        _expiry: Date,
      ) => user,
    ),
  };
  const passwords = { hash: vi.fn().mockResolvedValue('hashed-credential') };
  const audit = { append: vi.fn().mockResolvedValue(undefined) };
  return {
    repository,
    passwords,
    audit,
    service: new AdministratorBootstrapService(
      repository as unknown as UserAdministrationRepository,
      passwords as unknown as PasswordHasherService,
      { temporaryPasswordSeconds: 120 } as RegisteredAuthConfig,
      audit as unknown as AuditWriter,
      new AuditContextFactory(),
    ),
  };
}
