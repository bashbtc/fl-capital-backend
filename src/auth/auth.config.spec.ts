import { parseAuthConfig } from './auth.config.js';

describe('parseAuthConfig', () => {
  it('applies defaults and preserves encryption-key rotation order', () => {
    const first = 'a'.repeat(32);
    const second = 'b'.repeat(32);
    const config = parseAuthConfig({
      AUTH_MFA_ENCRYPTION_KEYS: `${first},${second}`,
    });
    expect(config.mfa.encryptionKeys).toEqual([first, second]);
    expect(config).toMatchObject({
      cookieSecure: false,
      jwt: { accessTokenSeconds: 600 },
      refresh: { tokenSeconds: 604_800, familySeconds: 2_592_000 },
      rateLimit: {
        signInPerMinute: 5,
        refreshPerMinute: 30,
        mfaSetupPerMinute: 10,
      },
    });
  });

  it.each([
    ['AUTH_COOKIE_SECURE', '1'],
    ['AUTH_ACCESS_TOKEN_SECONDS', '0'],
    ['AUTH_ACCESS_TOKEN_SECONDS', '901'],
    ['AUTH_MFA_WINDOW', '11'],
    ['AUTH_MFA_MAX_ATTEMPTS', ''],
    ['RATE_LIMIT_SIGN_IN_PER_MINUTE', '-1'],
    ['RATE_LIMIT_MFA_SETUP_PER_MINUTE', '0'],
  ])('rejects malformed %s', (key, value) => {
    expect(() => parseAuthConfig({ [key]: value })).toThrow(key);
  });

  it('validates every encryption key independently', () => {
    expect(() =>
      parseAuthConfig({
        AUTH_MFA_ENCRYPTION_KEYS: `${'a'.repeat(32)},short`,
      }),
    ).toThrow('AUTH_MFA_ENCRYPTION_KEYS entries');
  });
});
