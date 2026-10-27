import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { SessionsService } from './sessions.service.js';

const USER = {
  userId: 4,
  email: 'user@example.com',
  status: 'active',
  mustChangePassword: false,
  authVersion: 2,
  role: { roleId: 1, code: 'user', name: 'User' },
};
const SESSION_UUID = 'dc2c3245-0e1b-4eb8-8e8e-48de00752ae3';

describe('SessionsService', () => {
  it('creates sign-in and latest summaries from public client metadata', async () => {
    const fixture = createFixture();
    const session = activeSession();
    fixture.clientIp.normalize.mockReturnValue('8.8.8.8');
    fixture.clientIp.isPublic.mockReturnValue(true);
    fixture.geolocation.lookup.mockResolvedValue({
      countryCode: 'US',
      region: 'California',
      city: 'Mountain View',
    });
    fixture.clientInfo.parse.mockReturnValue(browserClient());
    fixture.repository.openForEligibleAccount.mockResolvedValue({
      outcome: 'opened',
      session,
    });

    await expect(
      fixture.service.create(SESSION_UUID, USER as never, ['pwd'], {
        ipAddress: '8.8.8.8',
        userAgent: 'Browser',
      }),
    ).resolves.toBe(session);
    expect(fixture.repository.openForEligibleAccount).toHaveBeenCalledWith(
      expect.objectContaining({
        sessionUuid: SESSION_UUID,
        signInIp: '8.8.8.8',
        signInCountryCode: 'US',
        lastIp: '8.8.8.8',
        lastCountryCode: 'US',
        lastBrowserName: 'Chrome',
        authenticationMethods: ['pwd'],
      }),
    );
  });

  it('skips private GeoIP and lets lookup failures degrade to unknown', async () => {
    const privateFixture = createFixture();
    privateFixture.clientIp.normalize.mockReturnValue('127.0.0.1');
    privateFixture.clientIp.isPublic.mockReturnValue(false);
    privateFixture.repository.openForEligibleAccount.mockResolvedValue({
      outcome: 'opened',
      session: activeSession(),
    });

    await privateFixture.service.create(SESSION_UUID, USER as never, ['pwd'], {
      ipAddress: '127.0.0.1',
    });
    expect(privateFixture.geolocation.lookup).not.toHaveBeenCalled();
    expect(
      privateFixture.repository.openForEligibleAccount,
    ).toHaveBeenCalledWith(expect.objectContaining({ lastCountryCode: null }));

    const failedFixture = createFixture();
    failedFixture.clientIp.normalize.mockReturnValue('8.8.8.8');
    failedFixture.clientIp.isPublic.mockReturnValue(true);
    failedFixture.geolocation.lookup.mockRejectedValue(new Error('failed'));
    failedFixture.repository.openForEligibleAccount.mockResolvedValue({
      outcome: 'opened',
      session: activeSession(),
    });
    await expect(
      failedFixture.service.create(SESSION_UUID, USER as never, ['pwd'], {
        ipAddress: '8.8.8.8',
      }),
    ).resolves.toBeDefined();
  });

  it('rejects a missing family or a no-longer-eligible account', async () => {
    const missing = createFixture();
    missing.repository.openForEligibleAccount.mockResolvedValue({
      outcome: 'family_unavailable',
    });
    await expect(
      missing.service.create(SESSION_UUID, USER as never, ['pwd'], {}),
    ).rejects.toThrow('Refresh-token family was not created for the session');

    const disabled = createFixture();
    disabled.repository.openForEligibleAccount.mockResolvedValue({
      outcome: 'account_ineligible',
    });
    await expect(
      disabled.service.create(SESSION_UUID, USER as never, ['pwd'], {}),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('records changed public addresses as access activity', async () => {
    const fixture = createFixture();
    const session = activeSession({ lastIp: '8.8.8.8' });
    fixture.repository.findForAuthentication.mockResolvedValue(session);
    fixture.clientIp.normalize.mockReturnValue('1.1.1.1');
    fixture.clientIp.isPublic.mockReturnValue(true);
    fixture.geolocation.lookup.mockResolvedValue({
      countryCode: 'AU',
      region: null,
      city: 'Sydney',
    });

    await expect(
      fixture.service.authenticate(USER.userId, SESSION_UUID, 2, {
        ipAddress: '1.1.1.1',
      }),
    ).resolves.toEqual({
      userId: USER.userId,
      email: USER.email,
      role: USER.role,
      sessionUuid: SESSION_UUID,
      authenticationMethods: ['pwd'],
      mfaEnrollmentRequired: true,
    });
    expect(fixture.repository.recordRequestActivity).toHaveBeenCalledWith(
      expect.objectContaining({
        activityType: 'access',
        ipAddress: '1.1.1.1',
        location: { countryCode: 'AU', region: null, city: 'Sydney' },
        markRefreshed: false,
      }),
    );
  });

  it('records client changes and clears location for an unresolved new IP', async () => {
    const fixture = createFixture();
    fixture.repository.findForAuthentication.mockResolvedValue(activeSession());
    fixture.clientIp.normalize.mockReturnValue('9.9.9.9');
    fixture.clientIp.isPublic.mockReturnValue(true);
    fixture.geolocation.lookup.mockResolvedValue({
      countryCode: null,
      region: null,
      city: null,
    });
    fixture.clientInfo.parse.mockReturnValue(browserClient());

    await fixture.service.authenticate(USER.userId, SESSION_UUID, 2, {
      ipAddress: '9.9.9.9',
      userAgent: 'Browser',
    });
    expect(fixture.repository.recordRequestActivity).toHaveBeenCalledWith(
      expect.objectContaining({
        ipAddress: '9.9.9.9',
        location: { countryCode: null, region: null, city: null },
        client: browserClient(),
      }),
    );
  });

  it('does not write unchanged metadata inside the touch interval', async () => {
    const fixture = createFixture();
    fixture.repository.findForAuthentication.mockResolvedValue(
      activeSession({
        lastIp: '8.8.8.8',
        lastUserAgent: 'Browser',
        lastBrowserName: 'Chrome',
        lastBrowserVersion: '140',
        lastOsName: 'Linux',
        lastOsVersion: null,
        lastDeviceType: 'desktop',
      }),
    );
    fixture.clientIp.normalize.mockReturnValue('8.8.8.8');
    fixture.clientInfo.parse.mockReturnValue(browserClient());

    await fixture.service.authenticate(USER.userId, SESSION_UUID, 2, {
      ipAddress: '8.8.8.8',
      userAgent: 'Browser',
    });
    expect(fixture.repository.recordRequestActivity).not.toHaveBeenCalled();
  });

  it('marks refresh timestamps while using refresh as the activity source', async () => {
    const fixture = createFixture();
    fixture.repository.findForAuthentication.mockResolvedValue(activeSession());

    await fixture.service.authenticate(
      USER.userId,
      SESSION_UUID,
      2,
      {},
      'refresh',
    );
    expect(fixture.repository.recordRequestActivity).toHaveBeenCalledWith(
      expect.objectContaining({
        activityType: 'refresh',
        markRefreshed: true,
      }),
    );
  });

  it('fails authentication if a concurrent activity update loses the active session', async () => {
    const fixture = createFixture();
    fixture.repository.findForAuthentication.mockResolvedValue(activeSession());
    fixture.repository.recordRequestActivity.mockResolvedValue(false);

    await expect(
      fixture.service.authenticate(
        USER.userId,
        SESSION_UUID,
        USER.authVersion,
        {},
        'refresh',
      ),
    ).resolves.toBeNull();
  });

  it.each([
    ['missing', null],
    ['revoked', activeSession({ revokedAt: new Date() })],
    ['expired', activeSession({ expiresAt: new Date(0) })],
    [
      'revoked family',
      activeSession({
        refreshTokenFamily: {
          revokedAt: new Date(),
          expiresAt: new Date(Date.now() + 60_000),
        },
      }),
    ],
    ['old session version', activeSession({ authVersion: 1 })],
    ['old user version', activeSession({ user: { ...USER, authVersion: 3 } })],
    ['disabled user', activeSession({ user: { ...USER, status: 'disabled' } })],
  ])('rejects a %s during authentication', async (_label, session) => {
    const fixture = createFixture();
    fixture.repository.findForAuthentication.mockResolvedValue(session);
    await expect(
      fixture.service.authenticate(USER.userId, SESSION_UUID, 2, {}),
    ).resolves.toBeNull();
  });

  it('rejects a JWT authentication-method mismatch', async () => {
    const fixture = createFixture();
    fixture.repository.findForAuthentication.mockResolvedValue(
      activeSession({ authenticationMethods: ['pwd'] }),
    );

    await expect(
      fixture.service.authenticate(USER.userId, SESSION_UUID, 2, {}, 'access', [
        'pwd',
        'mfa',
      ]),
    ).resolves.toBeNull();
    expect(fixture.repository.recordRequestActivity).not.toHaveBeenCalled();
  });

  it('presents sign-in/latest summaries and keyset-paginated activity', async () => {
    const fixture = createFixture();
    const row = activeSession({
      signInIp: '8.8.8.8',
      signInCountryCode: 'US',
      signInRegion: 'California',
      signInCity: 'Mountain View',
      lastIp: '1.1.1.1',
      lastCountryCode: 'AU',
      lastRegion: null,
      lastCity: 'Sydney',
      lastBrowserName: 'Chrome',
      lastBrowserVersion: '140',
    });
    fixture.repository.findActiveForUser.mockResolvedValue([row]);
    fixture.repository.findOwnedActivity.mockResolvedValue([
      activity(3, 'refresh'),
      activity(2, 'access'),
      activity(1, 'sign_in'),
    ]);

    await expect(
      fixture.service.list(USER.userId, SESSION_UUID),
    ).resolves.toEqual([
      expect.objectContaining({
        signIn: {
          ipAddress: '8.8.8.8',
          location: {
            countryCode: 'US',
            region: 'California',
            city: 'Mountain View',
          },
        },
        ipAddress: '1.1.1.1',
        location: { countryCode: 'AU', region: null, city: 'Sydney' },
      }),
    ]);
    const page = await fixture.service.activity(
      USER.userId,
      SESSION_UUID,
      undefined,
      2,
    );
    expect(page.items).toHaveLength(2);
    expect(page.nextCursor).toEqual(expect.any(String));
    await expect(
      fixture.service.activity(USER.userId, SESSION_UUID, 'invalid', 20),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('keeps activity owner-only and reports inactive revocation as not found', async () => {
    const fixture = createFixture();
    fixture.repository.findOwnedActivity.mockResolvedValue(null);
    fixture.repository.revokeOwned.mockResolvedValue(false);
    await expect(
      fixture.service.activity(USER.userId, SESSION_UUID, undefined, 20),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(
      fixture.service.revokeOwned(USER.userId, SESSION_UUID),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('supports idempotent revocation for public sign-out', async () => {
    const fixture = createFixture();
    fixture.repository.revokeOwned.mockResolvedValue(false);

    await expect(
      fixture.service.revokeIfOwned(USER.userId, SESSION_UUID),
    ).resolves.toBeUndefined();
    expect(fixture.repository.revokeOwned).toHaveBeenCalledWith(
      USER.userId,
      SESSION_UUID,
      expect.any(Date),
      'user_sign_out',
    );
  });

  it('revokes all active sessions for the user', async () => {
    const fixture = createFixture();

    await fixture.service.revokeAll(USER.userId, 'sign_out_all');

    expect(fixture.repository.revokeAllForUser).toHaveBeenCalledWith(
      USER.userId,
      expect.any(Date),
      'sign_out_all',
    );
  });

  it('validates and decodes activity cursors before querying', async () => {
    const fixture = createFixture();
    fixture.repository.findOwnedActivity.mockResolvedValue([]);
    const invalid = Buffer.from(
      JSON.stringify({ at: '2026-01-01T00:00:00.000Z', id: 0 }),
    ).toString('base64url');
    const valid = Buffer.from(
      JSON.stringify({ at: '2026-01-01T00:00:00.000Z', id: 2 }),
    ).toString('base64url');

    await expect(
      fixture.service.activity(USER.userId, SESSION_UUID, invalid, 20),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      fixture.service.activity(USER.userId, SESSION_UUID, valid, 20),
    ).resolves.toMatchObject({ items: [], nextCursor: null });
    expect(fixture.repository.findOwnedActivity).toHaveBeenCalledWith(
      USER.userId,
      SESSION_UUID,
      {
        occurredAt: new Date('2026-01-01T00:00:00.000Z'),
        loginSessionActivityId: 2,
      },
      21,
    );
  });
});

function createFixture() {
  const repository = {
    openForEligibleAccount: vi.fn(),
    findForAuthentication: vi.fn(),
    recordRequestActivity: vi.fn().mockResolvedValue(true),
    findActiveForUser: vi.fn(),
    findOwnedActivity: vi.fn(),
    revokeOwned: vi.fn(),
    revokeAllForUser: vi.fn().mockResolvedValue(true),
  };
  const clientInfo = {
    parse: vi.fn().mockReturnValue({
      userAgent: null,
      browserName: null,
      browserVersion: null,
      osName: null,
      osVersion: null,
      deviceType: 'unknown',
    }),
  };
  const clientIp = {
    normalize: vi.fn().mockReturnValue(null),
    isPublic: vi.fn(),
  };
  const geolocation = { lookup: vi.fn() };
  const config = {
    touchIntervalSeconds: 60,
    retentionDays: 90,
    cleanupIntervalSeconds: 86_400,
  };
  const service = new SessionsService(
    repository as never,
    clientInfo as never,
    clientIp as never,
    geolocation as never,
    config as never,
  );
  return { service, repository, clientInfo, clientIp, geolocation };
}

function activeSession(overrides: Record<string, unknown> = {}) {
  return {
    loginSessionId: 10,
    sessionUuid: SESSION_UUID,
    userId: USER.userId,
    user: USER,
    authVersion: 2,
    refreshTokenFamilyId: 8,
    createdAt: new Date(),
    lastSeenAt: new Date(),
    lastRefreshedAt: null,
    expiresAt: new Date(Date.now() + 60_000),
    revokedAt: null,
    signInIp: null,
    signInCountryCode: null,
    signInRegion: null,
    signInCity: null,
    lastIp: null,
    lastIpChangedAt: null,
    lastUserAgent: null,
    lastBrowserName: null,
    lastBrowserVersion: null,
    lastOsName: null,
    lastOsVersion: null,
    lastDeviceType: 'unknown',
    lastCountryCode: null,
    lastRegion: null,
    lastCity: null,
    authenticationMethods: ['pwd'],
    refreshTokenFamily: {
      revokedAt: null,
      expiresAt: new Date(Date.now() + 60_000),
    },
    ...overrides,
  };
}

function browserClient() {
  return {
    userAgent: 'Browser',
    browserName: 'Chrome',
    browserVersion: '140',
    osName: 'Linux',
    osVersion: null,
    deviceType: 'desktop' as const,
  };
}

function activity(id: number, activityType: 'sign_in' | 'access' | 'refresh') {
  return {
    loginSessionActivityId: id,
    occurredAt: new Date(`2026-01-0${id}T00:00:00.000Z`),
    activityType,
    ipAddress: null,
    countryCode: null,
    region: null,
    city: null,
    browserName: null,
    browserVersion: null,
    osName: null,
    osVersion: null,
    deviceType: 'unknown' as const,
  };
}
