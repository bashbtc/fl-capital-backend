import { ConflictException, UnauthorizedException } from '@nestjs/common';
import { AuthenticationError } from '@nestjs/authentication';
import { MfaEnrollmentRequiredException } from '../exception/mfa-enrollment-required.exception.js';
import { AuthenticationService } from './authentication.service.js';

const USER = {
  userId: 7,
  email: 'user@example.com',
  passwordHash: 'encoded',
  status: 'active',
  mustChangePassword: false,
  authVersion: 3,
  role: { roleId: 1, code: 'user', name: 'User' },
};
const TOKENS = {
  accessToken: 'access',
  refreshToken: 'refresh',
  expiresIn: 600,
};
const CONTEXT = {
  sessionUuid: '8a56ff84-62c8-4075-bad7-201b022a6991',
  familyExpiresAt: new Date('2027-01-01T00:00:00Z'),
  userId: USER.userId,
  authenticationMethods: ['pwd', 'mfa'],
  claims: { ver: USER.authVersion, amr: ['pwd', 'mfa'] },
};
const PASSWORD_CONTEXT = {
  sessionUuid: CONTEXT.sessionUuid,
  familyExpiresAt: CONTEXT.familyExpiresAt,
  claims: { ver: USER.authVersion, amr: ['pwd'] },
};

describe('AuthenticationService', () => {
  it('issues a password session and returns a browser-safe principal', async () => {
    const fixture = createFixture();

    const result = await fixture.service.signIn(
      USER.email,
      'password',
      undefined,
      { ipAddress: '203.0.113.1' },
    );

    expect(fixture.tokens.issue).toHaveBeenCalledWith(
      String(USER.userId),
      expect.objectContaining({
        method: 'password',
        claims: expect.objectContaining({
          ver: USER.authVersion,
          amr: ['pwd'],
          sid: expect.any(String),
        }),
      }),
    );
    expect(fixture.sessions.create).toHaveBeenCalledWith(
      expect.any(String),
      USER,
      ['pwd'],
      { ipAddress: '203.0.113.1' },
    );
    expect(result).toEqual({
      tokens: TOKENS,
      familyExpiresAt: CONTEXT.familyExpiresAt,
      mfaEnrollmentRequired: true,
      principal: {
        userId: USER.userId,
        email: USER.email,
        role: USER.role,
        sessionUuid: expect.any(String),
        authenticationMethods: ['pwd'],
        mfaEnrollmentRequired: true,
      },
    });
    expect(fixture.telemetry.recordSignInSuccess).toHaveBeenCalledOnce();
  });

  it('records a fully authenticated principal when TOTP is enrolled', async () => {
    const fixture = createFixture();
    fixture.store.contextForOpaqueToken.mockResolvedValue(CONTEXT);

    const result = await fixture.service.signIn(
      USER.email,
      'password',
      '123456',
      {},
    );

    expect(fixture.sessions.create).toHaveBeenCalledWith(
      expect.any(String),
      USER,
      ['pwd', 'mfa'],
      {},
    );
    expect(result.principal).toMatchObject({
      authenticationMethods: ['pwd', 'mfa'],
      mfaEnrollmentRequired: false,
    });
    expect(result.mfaEnrollmentRequired).toBe(false);
  });

  it.each([
    ['missing user', null, true],
    ['wrong password', USER, false],
    ['disabled account', { ...USER, status: 'disabled' }, true],
  ])(
    'rejects a %s without disclosing it',
    async (_label, user, passwordValid) => {
      const fixture = createFixture();
      fixture.users.findForSignIn.mockResolvedValue(user);
      fixture.passwords.verify.mockResolvedValue(passwordValid);

      await expect(
        fixture.service.signIn(USER.email, 'password', undefined, {}),
      ).rejects.toEqual(
        new UnauthorizedException('Email or password is invalid'),
      );
      expect(fixture.telemetry.recordSignInFailure).toHaveBeenCalledOnce();
      expect(fixture.tokens.issue).not.toHaveBeenCalled();
    },
  );

  it('requires a temporary password to be completed first', async () => {
    const fixture = createFixture();
    fixture.users.findForSignIn.mockResolvedValue({
      ...USER,
      mustChangePassword: true,
    });

    await expect(
      fixture.service.signIn(USER.email, 'password', undefined, {}),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(fixture.telemetry.recordSignInFailure).toHaveBeenCalledOnce();
  });

  it('upgrades an obsolete password hash without invalidating sessions', async () => {
    const fixture = createFixture();
    fixture.passwords.needsRehash.mockReturnValue(true);
    fixture.passwords.hash.mockResolvedValue('upgraded');

    await fixture.service.signIn(USER.email, 'password', '123456', {});

    expect(fixture.users.updateHashWithoutInvalidating).toHaveBeenCalledWith(
      USER.userId,
      'upgraded',
    );
    expect(fixture.tokens.issue).toHaveBeenCalledWith(
      String(USER.userId),
      expect.objectContaining({ secondFactor: { code: '123456' } }),
    );
  });

  it('records token issuance failures', async () => {
    const fixture = createFixture();
    fixture.tokens.issue.mockRejectedValue(new Error('invalid MFA'));

    await expect(
      fixture.service.signIn(USER.email, 'password', '000000', {}),
    ).rejects.toThrow('invalid MFA');
    expect(fixture.telemetry.recordSignInFailure).toHaveBeenCalledOnce();
  });

  it('fails closed when an issued family cannot be read', async () => {
    const fixture = createFixture();
    fixture.store.contextForOpaqueToken.mockResolvedValue(null);

    await expect(
      fixture.service.signIn(USER.email, 'password', undefined, {}),
    ).rejects.toThrow('Issued refresh-token family cannot be found');
    expect(fixture.tokens.revoke).toHaveBeenCalledWith(TOKENS.refreshToken);
  });

  it('revokes issuance when the persisted token methods are not canonical', async () => {
    const fixture = createFixture();
    fixture.store.contextForOpaqueToken.mockResolvedValue({
      ...PASSWORD_CONTEXT,
      claims: { ver: USER.authVersion, amr: ['mfa'] },
    });

    await expect(
      fixture.service.signIn(USER.email, 'password', undefined, {}),
    ).rejects.toThrow('Issued access-token methods are invalid');
    expect(fixture.tokens.revoke).toHaveBeenCalledWith(TOKENS.refreshToken);
    expect(fixture.sessions.create).not.toHaveBeenCalled();
  });

  it('revokes issued tokens if session persistence fails', async () => {
    const fixture = createFixture();
    fixture.sessions.create.mockRejectedValue(new Error('database failed'));

    await expect(
      fixture.service.signIn(USER.email, 'password', undefined, {}),
    ).rejects.toThrow('database failed');
    expect(fixture.tokens.revoke).toHaveBeenCalledWith(TOKENS.refreshToken);
  });

  it('rotates a refresh token and authenticates its server-side session', async () => {
    const fixture = createFixture();
    const nextTokens = { ...TOKENS, refreshToken: 'next-refresh' };
    fixture.tokens.refresh.mockResolvedValue(nextTokens);
    fixture.store.sessionContextForOpaqueToken
      .mockResolvedValueOnce(CONTEXT)
      .mockResolvedValueOnce(CONTEXT);
    fixture.sessions.authenticate.mockResolvedValue({
      userId: USER.userId,
      email: USER.email,
      role: USER.role,
      sessionUuid: CONTEXT.sessionUuid,
      authenticationMethods: ['pwd', 'mfa'],
      mfaEnrollmentRequired: false,
    });

    const result = await fixture.service.refresh('old-refresh', {
      ipAddress: '8.8.8.8',
      userAgent: 'Browser',
    });

    expect(fixture.sessions.authenticate).toHaveBeenCalledWith(
      USER.userId,
      CONTEXT.sessionUuid,
      USER.authVersion,
      { ipAddress: '8.8.8.8', userAgent: 'Browser' },
      'refresh',
      ['pwd', 'mfa'],
    );
    expect(result.tokens).toBe(nextTokens);
    expect(fixture.telemetry.recordRefreshSuccess).toHaveBeenCalledOnce();
  });

  it('records refresh failures from the token service', async () => {
    const fixture = createFixture();
    fixture.tokens.refresh.mockRejectedValue(new Error('reused'));

    await expect(fixture.service.refresh('refresh')).rejects.toThrow('reused');
    expect(fixture.telemetry.recordRefreshFailure).toHaveBeenCalledOnce();
  });

  it('revokes password-only refresh credentials before rotation', async () => {
    const fixture = createFixture();
    fixture.store.sessionContextForOpaqueToken.mockResolvedValue({
      ...CONTEXT,
      authenticationMethods: ['pwd'],
      claims: { ver: USER.authVersion, amr: ['pwd'] },
    });

    await expect(fixture.service.refresh('refresh')).rejects.toBeInstanceOf(
      MfaEnrollmentRequiredException,
    );
    expect(fixture.tokens.revoke).toHaveBeenCalledWith('refresh');
    expect(fixture.tokens.refresh).not.toHaveBeenCalled();
    expect(fixture.telemetry.recordRefreshFailure).toHaveBeenCalledOnce();
  });

  it('revokes refresh credentials when JWT and database methods differ', async () => {
    const fixture = createFixture();
    fixture.store.sessionContextForOpaqueToken.mockResolvedValue({
      ...CONTEXT,
      authenticationMethods: ['pwd', 'mfa'],
      claims: { ver: USER.authVersion, amr: ['pwd'] },
    });

    await expect(fixture.service.refresh('refresh')).rejects.toEqual(
      new UnauthorizedException('Refresh session is invalid'),
    );
    expect(fixture.tokens.revoke).toHaveBeenCalledWith('refresh');
    expect(fixture.tokens.refresh).not.toHaveBeenCalled();
  });

  it('fails closed for missing refresh context and successor context', async () => {
    const missingBefore = createFixture();
    missingBefore.store.sessionContextForOpaqueToken.mockResolvedValue(null);
    await expect(missingBefore.service.refresh('refresh')).rejects.toEqual(
      new UnauthorizedException('Refresh token is invalid'),
    );

    const missingAfter = createFixture();
    missingAfter.store.sessionContextForOpaqueToken
      .mockResolvedValueOnce(CONTEXT)
      .mockResolvedValueOnce(null);
    await expect(missingAfter.service.refresh('refresh')).rejects.toThrow(
      'Rotated refresh-token family cannot be found',
    );
  });

  it('revokes a rotated token with non-canonical successor methods', async () => {
    const fixture = createFixture();
    fixture.store.sessionContextForOpaqueToken
      .mockResolvedValueOnce(CONTEXT)
      .mockResolvedValueOnce({
        ...CONTEXT,
        claims: { ver: USER.authVersion, amr: ['mfa'] },
      });

    await expect(fixture.service.refresh('refresh')).rejects.toEqual(
      new UnauthorizedException('Refresh session is invalid'),
    );
    expect(fixture.tokens.revoke).toHaveBeenCalledWith(TOKENS.refreshToken);
    expect(fixture.sessions.authenticate).not.toHaveBeenCalled();
    expect(fixture.telemetry.recordRefreshFailure).toHaveBeenCalledOnce();
  });

  it('revokes a rotated token when its session is inactive', async () => {
    const fixture = createFixture();
    fixture.store.sessionContextForOpaqueToken
      .mockResolvedValueOnce(CONTEXT)
      .mockResolvedValueOnce(CONTEXT);
    fixture.sessions.authenticate.mockResolvedValue(null);

    await expect(fixture.service.refresh('refresh')).rejects.toEqual(
      new UnauthorizedException('Session is no longer active'),
    );
    expect(fixture.tokens.revoke).toHaveBeenCalledWith(TOKENS.refreshToken);
  });

  it('supports one-session and all-session sign-out', async () => {
    const fixture = createFixture();

    await fixture.service.signOut(null, null);
    expect(fixture.tokens.revoke).not.toHaveBeenCalled();
    await fixture.service.signOut('refresh', 'access');
    expect(fixture.tokens.revoke).toHaveBeenCalledWith('refresh');
    expect(fixture.accessTokens.verify).toHaveBeenCalledWith('access');
    expect(fixture.sessions.revokeIfOwned).toHaveBeenCalledWith(
      USER.userId,
      CONTEXT.sessionUuid,
      'user_sign_out',
    );
    await fixture.service.signOutAll(USER.userId);
    expect(fixture.users.incrementAuthVersion).toHaveBeenCalledWith(
      USER.userId,
    );
    expect(fixture.sessions.revokeAll).toHaveBeenCalledWith(
      USER.userId,
      'sign_out_all',
    );
    expect(fixture.tokens.revokeAll).not.toHaveBeenCalled();
    expect(fixture.telemetry.recordSessionRevocation).toHaveBeenCalledTimes(3);
  });

  it('keeps sign-out idempotent for an invalid access cookie', async () => {
    const fixture = createFixture();
    fixture.accessTokens.verify.mockRejectedValue(
      new AuthenticationError('invalid'),
    );

    await expect(
      fixture.service.signOut(null, 'invalid-access'),
    ).resolves.toBeUndefined();
    expect(fixture.sessions.revokeIfOwned).not.toHaveBeenCalled();
  });

  it('does not hide operational failures while signing out', async () => {
    const fixture = createFixture();
    const verificationError = new Error('token verifier unavailable');
    fixture.accessTokens.verify.mockRejectedValue(verificationError);

    await expect(fixture.service.signOut(null, 'access')).rejects.toBe(
      verificationError,
    );
    expect(fixture.sessions.revokeIfOwned).not.toHaveBeenCalled();
    expect(fixture.telemetry.recordSessionRevocation).not.toHaveBeenCalled();
  });

  it('invalidates sessions after every credential-changing operation', async () => {
    const fixture = createFixture();
    fixture.users.completeTemporaryPassword.mockResolvedValue(USER);
    fixture.users.changePassword.mockResolvedValue(USER);

    await fixture.service.completeTemporaryPassword(
      USER.email,
      'temporary',
      'new-password',
    );
    await fixture.service.changePassword(USER.userId, 'old', 'new');
    await fixture.service.invalidateForMfaChange(USER.userId);

    expect(fixture.sessions.revokeAll).toHaveBeenCalledWith(
      USER.userId,
      'password_change',
    );
    expect(fixture.sessions.revokeAll).toHaveBeenCalledWith(
      USER.userId,
      'mfa_change',
    );
  });
});

function createFixture() {
  const users = {
    findForSignIn: vi.fn().mockResolvedValue(USER),
    updateHashWithoutInvalidating: vi.fn().mockResolvedValue(undefined),
    incrementAuthVersion: vi.fn().mockResolvedValue(4),
    completeTemporaryPassword: vi.fn(),
    changePassword: vi.fn(),
  };
  const passwords = {
    verify: vi.fn().mockResolvedValue(true),
    needsRehash: vi.fn().mockReturnValue(false),
    hash: vi.fn(),
  };
  const tokens = {
    issue: vi.fn().mockResolvedValue(TOKENS),
    refresh: vi.fn().mockResolvedValue(TOKENS),
    revoke: vi.fn().mockResolvedValue(true),
    revokeAll: vi.fn().mockResolvedValue(undefined),
  };
  const store = {
    contextForOpaqueToken: vi.fn().mockResolvedValue(PASSWORD_CONTEXT),
    sessionContextForOpaqueToken: vi.fn().mockResolvedValue(CONTEXT),
  };
  const sessions = {
    create: vi.fn().mockResolvedValue(undefined),
    authenticate: vi.fn(),
    revokeAll: vi.fn().mockResolvedValue(undefined),
    revokeIfOwned: vi.fn().mockResolvedValue(undefined),
  };
  const telemetry = {
    recordSignInFailure: vi.fn(),
    recordSignInSuccess: vi.fn(),
    recordRefreshFailure: vi.fn(),
    recordRefreshSuccess: vi.fn(),
    recordSessionRevocation: vi.fn(),
  };
  const accessTokens = {
    verify: vi.fn().mockResolvedValue({
      sub: String(USER.userId),
      sid: CONTEXT.sessionUuid,
      ver: USER.authVersion,
      amr: ['pwd'],
    }),
  };
  const service = new AuthenticationService(
    users as never,
    passwords as never,
    tokens as never,
    store as never,
    sessions as never,
    telemetry as never,
    accessTokens as never,
  );
  return {
    service,
    users,
    passwords,
    tokens,
    store,
    sessions,
    telemetry,
    accessTokens,
  };
}
