import { validateEnvironment } from './environment.js';

describe('validateEnvironment', () => {
  const database = {
    DATABASE_URL: 'postgresql://user:password@localhost:15432/database',
  };

  it('returns only the explicit normalized application contract', () => {
    const result = validateEnvironment({
      ...database,
      UNRELATED_SYSTEM_VALUE: 'ignored',
      FRONTEND_ORIGINS:
        'http://localhost:5173,https://backoffice.example.com,http://localhost:5173',
    });

    expect(result).not.toHaveProperty('UNRELATED_SYSTEM_VALUE');
    expect(result).toMatchObject({
      NODE_ENV: 'development',
      PORT: 3000,
      LOG_LEVEL: 'info',
      FRONTEND_ORIGINS: [
        'http://localhost:5173',
        'https://backoffice.example.com',
      ],
      TRUST_PROXY: false,
      GEOIP_DATABASE_PATH: null,
    });
  });

  it.each(['prodution', 'local', ''])(
    'rejects unknown NODE_ENV %j',
    (value) => {
      expect(() =>
        validateEnvironment({ ...database, NODE_ENV: value }),
      ).toThrow('NODE_ENV');
    },
  );

  it('enforces every production-only safety rule', () => {
    const production = {
      ...database,
      NODE_ENV: 'production',
      AUTH_JWT_SECRET: 'production-jwt-secret-at-least-thirty-two-bytes',
      AUTH_MFA_ENCRYPTION_KEYS:
        'production-mfa-secret-at-least-thirty-two-bytes',
    };
    expect(() =>
      validateEnvironment({ ...production, AUTH_COOKIE_SECURE: 'false' }),
    ).toThrow('AUTH_COOKIE_SECURE must be true in production');
    expect(() =>
      validateEnvironment({ ...production, API_DOCS_ENABLED: 'true' }),
    ).toThrow('API_DOCS_ENABLED must be false in production');
    expect(() =>
      validateEnvironment({
        ...database,
        NODE_ENV: 'production',
        AUTH_COOKIE_SECURE: 'true',
      }),
    ).toThrow('AUTH_JWT_SECRET is required');
  });

  it('rejects cross-field refresh lifetime violations', () => {
    expect(() =>
      validateEnvironment({
        ...database,
        AUTH_REFRESH_TOKEN_SECONDS: '101',
        AUTH_REFRESH_FAMILY_SECONDS: '100',
      }),
    ).toThrow(
      'AUTH_REFRESH_TOKEN_SECONDS must not exceed AUTH_REFRESH_FAMILY_SECONDS',
    );
  });

  it('rejects malformed values without disclosing credentials or secrets', () => {
    const invalidUrl = 'mysql://sensitive-user:sensitive-password@example/db';
    let databaseError: Error | undefined;
    try {
      validateEnvironment({ DATABASE_URL: invalidUrl });
    } catch (error) {
      databaseError = error as Error;
    }
    expect(databaseError?.message).toBe(
      'DATABASE_URL must be a valid PostgreSQL URL',
    );
    expect(databaseError?.message).not.toContain('sensitive');

    const secret = 'too-short-secret';
    let secretError: Error | undefined;
    try {
      validateEnvironment({ ...database, AUTH_JWT_SECRET: secret });
    } catch (error) {
      secretError = error as Error;
    }
    expect(secretError?.message).not.toContain(secret);
  });

  it('accepts disabled or absolute GeoIP paths and rejects relative paths', () => {
    expect(validateEnvironment(database).GEOIP_DATABASE_PATH).toBeNull();
    expect(
      validateEnvironment({
        ...database,
        GEOIP_DATABASE_PATH: '/var/lib/flcapital/geoip/dbip-city-lite.mmdb',
      }).GEOIP_DATABASE_PATH,
    ).toBe('/var/lib/flcapital/geoip/dbip-city-lite.mmdb');
    expect(() =>
      validateEnvironment({
        ...database,
        GEOIP_DATABASE_PATH: './dbip-city-lite.mmdb',
      }),
    ).toThrow('GEOIP_DATABASE_PATH must be an absolute path');
  });

  it('accepts typed boolean and numeric values from programmatic callers', () => {
    expect(
      validateEnvironment({
        ...database,
        AUTH_COOKIE_SECURE: true,
        PORT: 4_000,
      }),
    ).toMatchObject({ AUTH_COOKIE_SECURE: true, PORT: 4_000 });
  });

  it('rejects malformed origins without echoing their values', () => {
    expect(() =>
      validateEnvironment({
        ...database,
        FRONTEND_ORIGINS: 'http://localhost:5173,',
      }),
    ).toThrow('FRONTEND_ORIGINS must not contain empty entries');
    expect(() =>
      validateEnvironment({
        ...database,
        FRONTEND_ORIGINS: 'not an origin',
      }),
    ).toThrow('FRONTEND_ORIGINS contains an invalid origin at position 1');
  });

  it.each([
    '127.0.0.1/24/extra',
    'not-an-ip',
    '127.0.0.1/prefix',
    '127.0.0.1/33',
  ])('rejects invalid trust-proxy expression %j', (value) => {
    expect(() =>
      validateEnvironment({ ...database, TRUST_PROXY: value }),
    ).toThrow('TRUST_PROXY');
  });

  it('accepts an individual proxy address without a subnet prefix', () => {
    expect(
      validateEnvironment({ ...database, TRUST_PROXY: '127.0.0.1' })
        .TRUST_PROXY,
    ).toBe('127.0.0.1');
  });
});
