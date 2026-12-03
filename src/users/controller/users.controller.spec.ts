import type { Request } from 'express';
import { AuditContextFactory } from '../../audit/service/audit-context.factory.js';
import { UsersController } from './users.controller.js';
import type { AuthPrincipal } from '../../auth/auth.types.js';

const ACTOR = {
  userId: 1,
  email: 'administrator@example.com',
  role: { roleId: 1, code: 'administrator', name: 'Administrator' },
  sessionUuid: '8a56ff84-62c8-4075-bad7-201b022a6991',
  authenticationMethods: ['pwd', 'mfa'],
  mfaEnrollmentRequired: false,
} as const satisfies AuthPrincipal;

const USER = {
  userId: 9,
  firstName: 'New',
  middleName: 'Test',
  lastName: 'User',
  email: 'new@example.com',
  role: 'user',
  status: 'active',
  mfaState: 'enrollment_required',
  mustChangePassword: true,
  lastSignedInAt: null,
  createdAt: new Date('2027-01-01T00:00:00Z'),
  updatedAt: new Date('2027-01-01T00:00:00Z'),
} as const;

describe('UsersController', () => {
  it('provisions users and delegates administrator resets', async () => {
    const provisioned = {
      user: USER,
      temporaryPassword: 'temporary',
      temporaryPasswordExpiresAt: new Date('2027-01-02T00:00:00Z'),
    };
    const administration = {
      provision: vi.fn().mockResolvedValue(provisioned),
      resetPassword: vi.fn().mockResolvedValue({
        userId: USER.userId,
        temporaryPassword: 'temporary',
        temporaryPasswordExpiresAt: provisioned.temporaryPasswordExpiresAt,
      }),
      resetMfa: vi.fn().mockResolvedValue(undefined),
    };
    const controller = new UsersController(
      administration as never,
      {} as never,
      new AuditContextFactory(),
    );
    const request = { id: 'controller-test' } as Request;
    const createInput = {
      firstName: USER.firstName,
      middleName: USER.middleName,
      lastName: USER.lastName,
      email: USER.email,
      roleCode: 'user' as const,
    };

    await expect(controller.create(ACTOR, request, createInput)).resolves.toBe(
      provisioned,
    );
    await expect(
      controller.resetPassword(ACTOR, request, USER.userId, {}),
    ).resolves.toMatchObject({
      userId: USER.userId,
      temporaryPassword: 'temporary',
    });
    await controller.resetMfa(ACTOR, request, USER.userId, {
      reason: 'Lost authenticator',
    });
    const actor = new AuditContextFactory().fromUser(ACTOR, 'controller-test');
    expect(administration.provision).toHaveBeenCalledWith(actor, createInput);
    expect(administration.resetPassword).toHaveBeenCalledWith(
      actor,
      USER.userId,
      undefined,
    );
    expect(administration.resetMfa).toHaveBeenCalledWith(
      actor,
      USER.userId,
      'Lost authenticator',
    );
  });
});
