import { UnauthorizedException } from '@nestjs/common';
import type { Response } from 'express';
import { MfaController } from './mfa.controller.js';
import { RATE_LIMIT_POLICY_KEY } from '../../config/rate-limit-policy.decorator.js';

const PRINCIPAL = {
  userId: 3,
  email: 'user@example.com',
  role: { roleId: 1, code: 'user' as const, name: 'User' },
  sessionUuid: '76ce3fdd-9e35-46b8-b42b-0587c09591c9',
  authenticationMethods: ['pwd'] as const,
  mfaEnrollmentRequired: true,
};

describe('MfaController', () => {
  it.each(['enroll', 'confirm'])('rate limits %s as MFA setup', (method) => {
    expect(
      Reflect.getMetadata(
        RATE_LIMIT_POLICY_KEY,
        controllerMethod(MfaController.prototype, method),
      ),
    ).toBe('mfaSetup');
  });

  it('starts TOTP enrollment for the authenticated user', async () => {
    const fixture = createFixture();

    await expect(fixture.controller.enroll(PRINCIPAL)).resolves.toEqual({
      secret: 'secret',
      uri: 'uri',
    });
    expect(fixture.mfa.enroll).toHaveBeenCalledWith(
      String(PRINCIPAL.userId),
      PRINCIPAL.email,
    );
  });

  it('confirms TOTP, invalidates sessions, and clears cookies', async () => {
    const fixture = createFixture();

    await fixture.controller.confirm(
      PRINCIPAL,
      { code: '123456' },
      fixture.response,
    );

    expect(fixture.mfa.confirm).toHaveBeenCalledWith(
      String(PRINCIPAL.userId),
      '123456',
    );
    expect(fixture.authentication.invalidateForMfaChange).toHaveBeenCalledWith(
      PRINCIPAL.userId,
    );
    expect(fixture.cookies.clear).toHaveBeenCalledWith(fixture.response);
  });

  it('rejects an invalid TOTP without invalidating sessions', async () => {
    const fixture = createFixture();
    fixture.mfa.confirm.mockResolvedValue(false);

    await expect(
      fixture.controller.confirm(
        PRINCIPAL,
        { code: '000000' },
        fixture.response,
      ),
    ).rejects.toEqual(new UnauthorizedException('Invalid code'));
    expect(
      fixture.authentication.invalidateForMfaChange,
    ).not.toHaveBeenCalled();
    expect(fixture.cookies.clear).not.toHaveBeenCalled();
  });
});

function createFixture() {
  const mfa = {
    enroll: vi.fn().mockResolvedValue({ secret: 'secret', uri: 'uri' }),
    confirm: vi.fn().mockResolvedValue(true),
  };
  const authentication = {
    invalidateForMfaChange: vi.fn().mockResolvedValue(undefined),
  };
  const cookies = { clear: vi.fn() };
  const response = {} as Response;
  return {
    mfa,
    authentication,
    cookies,
    response,
    controller: new MfaController(
      mfa as never,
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
