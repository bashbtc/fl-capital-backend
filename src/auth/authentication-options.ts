import type { AuthenticationModuleOptions } from '@nestjs/authentication';
import type { AuthConfig } from './auth.config.js';

export function createAuthenticationOptions(
  config: AuthConfig,
): AuthenticationModuleOptions {
  return {
    allowInMemoryStorage: false,
    accessToken: {
      key: config.jwt.secret,
      issuer: config.jwt.issuer,
      audience: config.jwt.audience,
      ttl: config.jwt.accessTokenSeconds * 1000,
      type: 'at+jwt',
    },
    refreshToken: {
      ttl: config.refresh.tokenSeconds * 1000,
      absoluteTtl: config.refresh.familySeconds * 1000,
    },
    mfa: {
      encryption: { keys: [...config.mfa.encryptionKeys] },
      issuer: config.mfa.issuer,
      window: config.mfa.window,
      maxAttempts: config.mfa.maxAttempts,
      lockoutWindow: config.mfa.lockoutSeconds * 1000,
    },
  };
}
