import type { AuthConfig } from './auth.config.js';
import { ACCESS_COOKIE_NAME, REFRESH_COOKIE_NAME } from './auth.constants.js';
import { createAuthenticationOptions } from './authentication-options.js';

const CONFIG: AuthConfig = {
  cookieSecure: true,
  jwt: {
    secret: 'x'.repeat(32),
    issuer: 'issuer',
    audience: 'audience',
    accessTokenSeconds: 600,
  },
  refresh: { tokenSeconds: 1_200, familySeconds: 2_400 },
  temporaryPasswordSeconds: 300,
  mfa: {
    encryptionKeys: ['y'.repeat(32)],
    issuer: 'FL Capital',
    window: 1,
    maxAttempts: 5,
    lockoutSeconds: 900,
  },
  rateLimit: {
    signInPerMinute: 5,
    refreshPerMinute: 30,
    mfaSetupPerMinute: 10,
  },
};

describe('authentication configuration', () => {
  it('uses stable cookie names', () => {
    expect(ACCESS_COOKIE_NAME).toBe('flcapital_access');
    expect(REFRESH_COOKIE_NAME).toBe('flcapital_refresh');
  });

  it('maps typed seconds into authentication module durations', () => {
    expect(createAuthenticationOptions(CONFIG)).toEqual({
      allowInMemoryStorage: false,
      accessToken: {
        key: CONFIG.jwt.secret,
        issuer: 'issuer',
        audience: 'audience',
        ttl: 600_000,
        type: 'at+jwt',
      },
      refreshToken: { ttl: 1_200_000, absoluteTtl: 2_400_000 },
      mfa: {
        encryption: { keys: [...CONFIG.mfa.encryptionKeys] },
        issuer: 'FL Capital',
        window: 1,
        maxAttempts: 5,
        lockoutWindow: 900_000,
      },
    });
  });
});
