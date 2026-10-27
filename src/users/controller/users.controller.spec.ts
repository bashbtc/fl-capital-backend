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

describe('UsersController', () => {
  it('provisions users and delegates administrator resets', async () => {
    const provisioned = {
      user: {
        userId: 9,
        email: 'new@example.com',
        role: { code: 'user' },
        temporaryPasswordExpiresAt: new Date('2027-01-01T00:00:00Z'),
      },
      temporaryPassword: 'temporary',
    };
    const administration = {
      provision: vi.fn().mockResolvedValue(provisioned),
      resetPassword: vi.fn().mockResolvedValue(provisioned),
      resetMfa: vi.fn().mockResolvedValue(undefined),
    };
    const controller = new UsersController(administration as never);

    expect(
      await controller.create(ACTOR, {
        email: 'new@example.com',
        roleCode: 'user',
      }),
    ).toEqual({
      user: {
        userId: 9,
        email: 'new@example.com',
        role: 'user',
        mustChangePassword: true,
        temporaryPasswordExpiresAt: provisioned.user.temporaryPasswordExpiresAt,
      },
      temporaryPassword: 'temporary',
    });
    expect(await controller.resetPassword(ACTOR, 9)).toEqual({
      userId: 9,
      temporaryPassword: 'temporary',
      temporaryPasswordExpiresAt: provisioned.user.temporaryPasswordExpiresAt,
    });
    await controller.resetMfa(ACTOR, 9);
    expect(administration.provision).toHaveBeenCalledWith(
      ACTOR.userId,
      'new@example.com',
      'user',
    );
    expect(administration.resetPassword).toHaveBeenCalledWith(ACTOR.userId, 9);
    expect(administration.resetMfa).toHaveBeenCalledWith(ACTOR.userId, 9);
  });
});
