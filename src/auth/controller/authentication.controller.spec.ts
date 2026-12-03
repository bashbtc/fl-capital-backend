import { UnauthorizedException } from '@nestjs/common';
import type { Request, Response } from 'express';
import { AuthenticationController } from './authentication.controller.js';
import { RATE_LIMIT_POLICY_KEY } from '../../config/rate-limit-policy.decorator.js';
import { AuthError } from '../auth.errors.js';

const PRINCIPAL = {
  userId: 3,
  email: 'user@example.com',
  role: { roleId: 1, code: 'user' as const, name: 'User' },
  sessionUuid: '76ce3fdd-9e35-46b8-b42b-0587c09591c9',
  authenticationMethods: ['pwd', 'mfa'] as const,
  mfaEnrollmentRequired: false,
};
const RESPONSE_USER = {
  capabilities: [],
  userId: PRINCIPAL.userId,
  email: PRINCIPAL.email,
  role: PRINCIPAL.role,
  sessionUuid: PRINCIPAL.sessionUuid,
  mfaEnrollmentRequired: false,
};
const ISSUED = {
  tokens: {
    accessToken: 'access',
    refreshToken: 'refresh',
    expiresIn: 600,
  },
  familyExpiresAt: new Date('2027-01-01T00:00:00Z'),
  principal: PRINCIPAL,
  mfaEnrollmentRequired: false,
};

describe('AuthenticationController', () => {
  it('declares named rate-limit policies without reading the environment', () => {
    expect(
      Reflect.getMetadata(
        RATE_LIMIT_POLICY_KEY,
        controllerMethod(AuthenticationController.prototype, 'signIn'),
      ),
    ).toBe('signIn');
    expect(
      Reflect.getMetadata(
        RATE_LIMIT_POLICY_KEY,
        controllerMethod(AuthenticationController.prototype, 'refresh'),
      ),
    ).toBe('refresh');
  });

  it('signs in, sets credential cookies, and returns the user', async () => {
    const fixture = createFixture();
    const request = requestFixture();

    await expect(
      fixture.controller.signIn(
        { email: PRINCIPAL.email, password: 'password' },
        request,
        fixture.response,
      ),
    ).resolves.toEqual({ user: RESPONSE_USER });
    expect(fixture.authentication.signIn).toHaveBeenCalledWith(
      PRINCIPAL.email,
      'password',
      undefined,
      { ipAddress: '203.0.113.1', userAgent: 'Browser' },
    );
    expect(fixture.cookies.set).toHaveBeenCalledWith(
      fixture.response,
      ISSUED.tokens,
      ISSUED.familyExpiresAt,
    );
  });

  it('sets only an access credential for an MFA enrollment session', async () => {
    const fixture = createFixture();
    fixture.authentication.signIn.mockResolvedValue({
      ...ISSUED,
      mfaEnrollmentRequired: true,
      principal: {
        ...PRINCIPAL,
        authenticationMethods: ['pwd'],
        mfaEnrollmentRequired: true,
      },
    });

    await fixture.controller.signIn(
      { email: PRINCIPAL.email, password: 'password' },
      requestFixture(),
      fixture.response,
    );

    expect(fixture.cookies.setAccessOnly).toHaveBeenCalledWith(
      fixture.response,
      ISSUED.tokens,
    );
    expect(fixture.cookies.set).not.toHaveBeenCalled();
  });

  it('rotates the refresh cookie and returns the user', async () => {
    const fixture = createFixture();
    const request = requestFixture();

    await expect(
      fixture.controller.refresh(request, fixture.response),
    ).resolves.toEqual({ user: RESPONSE_USER });
    expect(fixture.authentication.refresh).toHaveBeenCalledWith('refresh', {
      ipAddress: '203.0.113.1',
      userAgent: 'Browser',
    });
    expect(fixture.cookies.set).toHaveBeenCalledWith(
      fixture.response,
      ISSUED.tokens,
      ISSUED.familyExpiresAt,
    );
  });

  it('clears stale cookies when a password-only refresh is rejected', async () => {
    const fixture = createFixture();
    fixture.authentication.refresh.mockRejectedValue(
      new AuthError('mfa_enrollment_required'),
    );

    await expect(
      fixture.controller.refresh(requestFixture(), fixture.response),
    ).rejects.toMatchObject({ code: 'mfa_enrollment_required' });
    expect(fixture.cookies.clear).toHaveBeenCalledWith(fixture.response);
    expect(fixture.cookies.set).not.toHaveBeenCalled();
  });

  it('requires a refresh cookie before rotating credentials', async () => {
    const fixture = createFixture();
    fixture.cookies.refresh.mockReturnValue(null);

    await expect(
      fixture.controller.refresh(requestFixture(), fixture.response),
    ).rejects.toEqual(new UnauthorizedException('Refresh token is required'));
    expect(fixture.authentication.refresh).not.toHaveBeenCalled();
  });

  it('signs out with the available refresh cookie and clears cookies', async () => {
    const fixture = createFixture();

    await fixture.controller.signOut(requestFixture(), fixture.response);

    expect(fixture.authentication.signOut).toHaveBeenCalledWith(
      'refresh',
      'access',
      undefined,
    );
    expect(fixture.cookies.clear).toHaveBeenCalledWith(fixture.response);
  });

  it('signs out every device and clears cookies', async () => {
    const fixture = createFixture();

    await fixture.controller.signOutAll(PRINCIPAL, fixture.response);

    expect(fixture.authentication.signOutAll).toHaveBeenCalledWith(
      PRINCIPAL.userId,
    );
    expect(fixture.cookies.clear).toHaveBeenCalledWith(fixture.response);
  });

  it('returns the current authenticated user', () => {
    const fixture = createFixture();

    expect(fixture.controller.current(PRINCIPAL)).toEqual({
      user: RESPONSE_USER,
    });
  });
});

function createFixture() {
  const authentication = {
    signIn: vi.fn().mockResolvedValue(ISSUED),
    refresh: vi.fn().mockResolvedValue(ISSUED),
    signOut: vi.fn().mockResolvedValue(undefined),
    signOutAll: vi.fn().mockResolvedValue(undefined),
  };
  const cookies = {
    access: vi.fn().mockReturnValue('access'),
    refresh: vi.fn().mockReturnValue('refresh'),
    set: vi.fn(),
    setAccessOnly: vi.fn(),
    clear: vi.fn(),
  };
  const response = {} as Response;
  return {
    authentication,
    cookies,
    response,
    controller: new AuthenticationController(
      authentication as never,
      cookies as never,
      { resolve: vi.fn(async (user: unknown) => user) } as never,
    ),
  };
}

function requestFixture(): Request {
  return {
    ip: '203.0.113.1',
    get: vi.fn().mockReturnValue('Browser'),
  } as unknown as Request;
}

function controllerMethod(prototype: object, name: string): object {
  const method = Object.getOwnPropertyDescriptor(prototype, name)?.value as
    object | undefined;
  if (!method) {
    throw new Error(`Controller method ${name} was not found`);
  }
  return method;
}
