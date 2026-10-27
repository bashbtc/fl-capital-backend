import { Injectable, type ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';
import {
  AuthenticationError,
  AuthenticationProvider,
  AuthenticationRegistry,
  type AuthenticationResult,
} from '@nestjs/authentication';
import { ACCESS_COOKIE_NAME } from '../auth.constants.js';
import type { AuthPrincipal, AuthSessionClaims } from '../auth.types.js';
import { SessionsService } from '../../sessions/service/sessions.service.js';
import { AccessTokenVerifierService } from '../service/access-token-verifier.service.js';

function cookie(header: string | undefined): string | null {
  const prefix = `${ACCESS_COOKIE_NAME}=`;
  const value = header
    ?.split(';')
    .map((item) => item.trim())
    .find((item) => item.startsWith(prefix));
  return value ? value.slice(prefix.length) : null;
}

@Injectable()
export class CookieJwtAuthenticationProvider extends AuthenticationProvider<
  AuthPrincipal,
  AuthSessionClaims
> {
  constructor(
    private readonly accessTokens: AccessTokenVerifierService,
    private readonly sessions: SessionsService,
    registry: AuthenticationRegistry,
  ) {
    super();
    registry.registerProvider(this);
  }

  async authenticate(
    context: ExecutionContext,
  ): Promise<AuthenticationResult<AuthPrincipal, AuthSessionClaims> | null> {
    const token = cookie(this.header(context, 'cookie'));

    if (!token) {
      return null;
    }

    const claims = await this.accessTokens.verify(token);

    const request = context.switchToHttp().getRequest<Request>();
    const user = await this.sessions.authenticate(
      Number(claims.sub),
      claims.sid,
      claims.ver,
      { ipAddress: request.ip, userAgent: request.get('user-agent') },
      'access',
      claims.amr,
    );

    if (!user) {
      throw new AuthenticationError('Session is no longer active');
    }

    return {
      user,
      session: claims,
      ...(user.authenticationMethods.includes('mfa')
        ? { mfa: 'verified' as const }
        : {}),
    };
  }
}
