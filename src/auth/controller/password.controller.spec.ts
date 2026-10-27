import type { Response } from 'express';
import { PasswordController } from './password.controller.js';
import { RATE_LIMIT_POLICY_KEY } from '../../config/rate-limit-policy.decorator.js';

const PRINCIPAL = {
  userId: 3,
  email: 'user@example.com',
  role: { roleId: 1, code: 'user' as const, name: 'User' },
  sessionUuid: '76ce3fdd-9e35-46b8-b42b-0587c09591c9',
  authenticationMethods: ['pwd', 'mfa'] as const,
  mfaEnrollmentRequired: false,
};

describe('PasswordController', () => {
  it('uses the sign-in rate-limit policy for temporary credentials', () => {
    expect(
      Reflect.getMetadata(
        RATE_LIMIT_POLICY_KEY,
        controllerMethod(PasswordController.prototype, 'complete'),
      ),
    ).toBe('signIn');
  });

  it('completes a temporary password and clears cookies', async () => {
    const fixture = createFixture();

    await fixture.controller.complete(
      {
        email: PRINCIPAL.email,
        temporaryPassword: 'temporary',
        newPassword: 'new-password',
      },
      fixture.response,
    );

    expect(
      fixture.authentication.completeTemporaryPassword,
    ).toHaveBeenCalledWith(PRINCIPAL.email, 'temporary', 'new-password');
    expect(fixture.cookies.clear).toHaveBeenCalledWith(fixture.response);
  });

  it('changes the authenticated user password and clears cookies', async () => {
    const fixture = createFixture();

    await fixture.controller.change(
      PRINCIPAL,
      { currentPassword: 'old', newPassword: 'new-password' },
      fixture.response,
    );

    expect(fixture.authentication.changePassword).toHaveBeenCalledWith(
      PRINCIPAL.userId,
      'old',
      'new-password',
    );
    expect(fixture.cookies.clear).toHaveBeenCalledWith(fixture.response);
  });
});

function createFixture() {
  const authentication = {
    completeTemporaryPassword: vi.fn().mockResolvedValue(undefined),
    changePassword: vi.fn().mockResolvedValue(undefined),
  };
  const cookies = { clear: vi.fn() };
  const response = {} as Response;
  return {
    authentication,
    cookies,
    response,
    controller: new PasswordController(
      authentication as never,
      cookies as never,
    ),
  };
}

function controllerMethod(prototype: object, name: string): object {
  const method = Object.getOwnPropertyDescriptor(prototype, name)?.value as
    object | undefined;
  if (!method) {
    throw new Error(`Controller method ${name} was not found`);
  }
  return method;
}
