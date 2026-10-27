import { registerAs, type ConfigType } from '@nestjs/config';
import {
  NODE_ENVIRONMENTS,
  type EnvironmentSource,
} from '../config/configuration.types.js';
import {
  booleanValue,
  enumValue,
  integerValue,
  secretList,
  secretValue,
  stringValue,
} from '../config/environment-value.js';

export const AUTH_CONFIG_KEY = 'auth';

export interface AuthConfig {
  readonly cookieSecure: boolean;
  readonly jwt: Readonly<{
    secret: string;
    issuer: string;
    audience: string;
    accessTokenSeconds: number;
  }>;
  readonly refresh: Readonly<{
    tokenSeconds: number;
    familySeconds: number;
  }>;
  readonly temporaryPasswordSeconds: number;
  readonly mfa: Readonly<{
    encryptionKeys: readonly string[];
    issuer: string;
    window: number;
    maxAttempts: number;
    lockoutSeconds: number;
  }>;
  readonly rateLimit: Readonly<{
    signInPerMinute: number;
    refreshPerMinute: number;
    mfaSetupPerMinute: number;
  }>;
}

export function parseAuthConfig(environment: EnvironmentSource): AuthConfig {
  const production =
    enumValue(environment, 'NODE_ENV', NODE_ENVIRONMENTS, 'development') ===
    'production';
  const cookieSecure = booleanValue(
    environment,
    'AUTH_COOKIE_SECURE',
    production,
  );
  if (production && !cookieSecure) {
    throw new Error('AUTH_COOKIE_SECURE must be true in production');
  }
  const tokenSeconds = integerValue(
    environment,
    'AUTH_REFRESH_TOKEN_SECONDS',
    604_800,
    1,
    31_536_000,
  );
  const familySeconds = integerValue(
    environment,
    'AUTH_REFRESH_FAMILY_SECONDS',
    2_592_000,
    1,
    31_536_000,
  );
  if (tokenSeconds > familySeconds) {
    throw new Error(
      'AUTH_REFRESH_TOKEN_SECONDS must not exceed AUTH_REFRESH_FAMILY_SECONDS',
    );
  }
  return Object.freeze({
    cookieSecure,
    jwt: Object.freeze({
      secret: secretValue(
        environment,
        'AUTH_JWT_SECRET',
        'local-only-jwt-secret-change-before-deploying',
        production,
      ),
      issuer: stringValue(environment, 'AUTH_JWT_ISSUER', 'flcapital-backend'),
      audience: stringValue(
        environment,
        'AUTH_JWT_AUDIENCE',
        'flcapital-backoffice',
      ),
      accessTokenSeconds: integerValue(
        environment,
        'AUTH_ACCESS_TOKEN_SECONDS',
        600,
        1,
        900,
      ),
    }),
    refresh: Object.freeze({ tokenSeconds, familySeconds }),
    temporaryPasswordSeconds: integerValue(
      environment,
      'AUTH_TEMPORARY_PASSWORD_SECONDS',
      86_400,
      1,
      604_800,
    ),
    mfa: Object.freeze({
      encryptionKeys: secretList(
        environment,
        'AUTH_MFA_ENCRYPTION_KEYS',
        'local-only-mfa-encryption-key-change-before-deploying',
        production,
      ),
      issuer: stringValue(environment, 'AUTH_MFA_ISSUER', 'FL Capital'),
      window: integerValue(environment, 'AUTH_MFA_WINDOW', 1, 1, 10),
      maxAttempts: integerValue(
        environment,
        'AUTH_MFA_MAX_ATTEMPTS',
        5,
        1,
        100,
      ),
      lockoutSeconds: integerValue(
        environment,
        'AUTH_MFA_LOCKOUT_SECONDS',
        900,
        1,
        86_400,
      ),
    }),
    rateLimit: Object.freeze({
      signInPerMinute: integerValue(
        environment,
        'RATE_LIMIT_SIGN_IN_PER_MINUTE',
        5,
        1,
        100_000,
      ),
      refreshPerMinute: integerValue(
        environment,
        'RATE_LIMIT_REFRESH_PER_MINUTE',
        30,
        1,
        100_000,
      ),
      mfaSetupPerMinute: integerValue(
        environment,
        'RATE_LIMIT_MFA_SETUP_PER_MINUTE',
        10,
        1,
        100_000,
      ),
    }),
  });
}

export const authConfig = registerAs(AUTH_CONFIG_KEY, (): AuthConfig =>
  parseAuthConfig(process.env),
);
export type RegisteredAuthConfig = ConfigType<typeof authConfig>;
