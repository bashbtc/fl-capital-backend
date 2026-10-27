import { Inject, Injectable } from '@nestjs/common';
import { AuthenticationError, JwtVerifier } from '@nestjs/authentication';
import { isCanonicalAuthenticationMethods } from '../authentication-method.js';
import { authConfig, type RegisteredAuthConfig } from '../auth.config.js';
import type { AuthSessionClaims } from '../auth.types.js';

@Injectable()
export class AccessTokenVerifierService {
  private readonly verifier: JwtVerifier;

  constructor(@Inject(authConfig.KEY) config: RegisteredAuthConfig) {
    this.verifier = new JwtVerifier({
      key: config.jwt.secret,
      issuer: config.jwt.issuer,
      audience: config.jwt.audience,
      type: 'at+jwt',
      required: ['exp', 'iat', 'sub', 'sid', 'ver', 'amr'],
    });
  }

  async verify(token: string): Promise<AuthSessionClaims> {
    const claims = await this.verifier.verify(token);

    if (!validClaims(claims)) {
      throw new AuthenticationError('Invalid access token claims');
    }

    return claims;
  }
}

function validClaims(
  value: Record<string, unknown>,
): value is AuthSessionClaims {
  const userId = Number(value.sub);
  return (
    typeof value.sub === 'string' &&
    Number.isSafeInteger(userId) &&
    userId > 0 &&
    typeof value.sid === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      value.sid,
    ) &&
    Number.isSafeInteger(value.ver) &&
    Number(value.ver) > 0 &&
    isCanonicalAuthenticationMethods(value.amr)
  );
}
