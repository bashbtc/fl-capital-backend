import type { ExecutionContext } from '@nestjs/common';
import { AuthenticationError } from '@nestjs/authentication';
import { CookieJwtAuthenticationProvider } from './cookie-jwt-authentication.provider.js';

const SESSION_UUID = 'cda4d0d8-8bf2-40fb-a1a5-3b89b9b5e815';
const CLAIMS = {
  sub: '7',
  sid: SESSION_UUID,
  ver: 2,
  amr: ['pwd'],
  exp: 2_000_000_000,
  iat: 1_900_000_000,
};
const USER = {
  userId: 7,
  email: 'user@example.com',
  role: { roleId: 1, code: 'user', name: 'User' },
  sessionUuid: SESSION_UUID,
  authenticationMethods: ['pwd'],
  mfaEnrollmentRequired: true,
};

describe('CookieJwtAuthenticationProvider', () => {
  it('registers itself and ignores requests without the access cookie', async () => {
    const fixture = createFixture();

    expect(fixture.registry.registerProvider).toHaveBeenCalledWith(
      fixture.provider,
    );
    await expect(
      fixture.provider.authenticate(context('ignored=value')),
    ).resolves.toBeNull();
    expect(fixture.verify).not.toHaveBeenCalled();
  });

  it('validates the JWT claims and active server-side session', async () => {
    const fixture = createFixture();
    fixture.verify.mockResolvedValue(CLAIMS);
    fixture.sessions.authenticate.mockResolvedValue(USER);

    await expect(
      fixture.provider.authenticate(
        context('ignored=x; flcapital_access=signed.jwt.value'),
      ),
    ).resolves.toEqual({ user: USER, session: CLAIMS });
    expect(fixture.verify).toHaveBeenCalledWith('signed.jwt.value');
    expect(fixture.sessions.authenticate).toHaveBeenCalledWith(
      USER.userId,
      SESSION_UUID,
      2,
      { ipAddress: '203.0.113.10', userAgent: 'Browser' },
      'access',
      ['pwd'],
    );
  });

  it('marks an MFA-authenticated result', async () => {
    const fixture = createFixture();
    const claims = { ...CLAIMS, amr: ['pwd', 'mfa'] };
    fixture.verify.mockResolvedValue(claims);
    const authenticatedUser = {
      ...USER,
      authenticationMethods: ['pwd', 'mfa'],
      mfaEnrollmentRequired: false,
    };
    fixture.sessions.authenticate.mockResolvedValue(authenticatedUser);

    await expect(
      fixture.provider.authenticate(context('flcapital_access=token')),
    ).resolves.toEqual({
      user: authenticatedUser,
      session: claims,
      mfa: 'verified',
    });
  });

  it('fails closed when the session is no longer active', async () => {
    const fixture = createFixture();
    fixture.verify.mockResolvedValue(CLAIMS);
    fixture.sessions.authenticate.mockResolvedValue(null);

    await expect(
      fixture.provider.authenticate(context('flcapital_access=token')),
    ).rejects.toEqual(new AuthenticationError('Session is no longer active'));
  });
});

function createFixture() {
  const verify = vi.fn();
  const accessTokens = { verify };
  const sessions = { authenticate: vi.fn() };
  const registry = { registerProvider: vi.fn() };
  const provider = new CookieJwtAuthenticationProvider(
    accessTokens as never,
    sessions as never,
    registry as never,
    { resolve: vi.fn(async (user: unknown) => user) } as never,
  );
  return { provider, sessions, registry, verify };
}

function context(cookie?: string): ExecutionContext {
  const request = {
    headers: cookie ? { cookie } : {},
    ip: '203.0.113.10',
    get: vi.fn((name: string) =>
      name === 'user-agent' ? 'Browser' : undefined,
    ),
  };
  return {
    getType: () => 'http',
    getHandler: () => () => undefined,
    switchToHttp: () => ({
      getRequest: () => request,
      getResponse: () => ({}),
      getNext: () => undefined,
    }),
  } as unknown as ExecutionContext;
}
