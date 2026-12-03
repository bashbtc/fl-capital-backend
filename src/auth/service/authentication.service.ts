import { AuthError } from '../auth.errors.js';
import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import {
  AuthenticationError,
  TokenService,
  type TokenPair,
} from '@nestjs/authentication';
import type { AuthPrincipal } from '../auth.types.js';
import { PasswordHasherService } from './password-hasher.service.js';
import { AuthenticationTelemetryService } from './authentication-telemetry.service.js';
import { TypeormAuthenticationStore } from '../store/typeorm-authentication.store.js';
import {
  SessionsService,
  type SessionRequestMetadata,
} from '../../sessions/service/sessions.service.js';
import { UsersService } from '../../users/service/users.service.js';
import {
  authenticationMethodsMatch,
  isCanonicalAuthenticationMethods,
  isMfaAuthentication,
  isPasswordOnlyAuthentication,
} from '../authentication-method.js';
import { AccessTokenVerifierService } from './access-token-verifier.service.js';
import { ImpersonationService } from '../../impersonation/service/impersonation.service.js';

export interface IssuedBrowserTokens {
  tokens: TokenPair;
  familyExpiresAt: Date;
  principal: AuthPrincipal;
  mfaEnrollmentRequired: boolean;
}

@Injectable()
export class AuthenticationService {
  constructor(
    private readonly users: UsersService,
    private readonly passwords: PasswordHasherService,
    private readonly tokens: TokenService,
    private readonly store: TypeormAuthenticationStore,
    private readonly sessions: SessionsService,
    private readonly telemetry: AuthenticationTelemetryService,
    private readonly accessTokens: AccessTokenVerifierService,
    private readonly impersonation: ImpersonationService,
  ) {}

  async signIn(
    email: string,
    password: string,
    totpCode: string | undefined,
    metadata: SessionRequestMetadata,
  ): Promise<IssuedBrowserTokens> {
    const user = await this.users.findForSignIn(email);
    const passwordValid = await this.passwords.verify(
      user?.passwordHash,
      password,
    );

    if (!user || !passwordValid || user.status !== 'active') {
      this.telemetry.recordSignInFailure();
      throw new AuthError('invalid_credentials');
    }

    if (user.mustChangePassword) {
      this.telemetry.recordSignInFailure();
      throw new AuthError('password_change_required');
    }

    if (this.passwords.needsRehash(user.passwordHash)) {
      await this.users.updateHashWithoutInvalidating(
        user.userId,
        await this.passwords.hash(password),
      );
    }

    const sessionUuid = randomUUID();
    let issued: TokenPair;

    try {
      issued = await this.tokens.issue(String(user.userId), {
        method: 'password',
        claims: {
          sid: sessionUuid,
          ver: user.authVersion,
          amr: ['pwd'],
          auth_time: Math.floor(Date.now() / 1000),
        },
        ...(totpCode ? { secondFactor: { code: totpCode } } : {}),
      });
    } catch (error) {
      this.telemetry.recordSignInFailure();
      throw error;
    }
    const context = await this.store.contextForOpaqueToken(issued.refreshToken);

    if (!context) {
      await this.tokens.revoke(issued.refreshToken);
      throw new Error('Issued refresh-token family cannot be found');
    }
    const authenticationMethods = context.claims?.amr;
    if (!isCanonicalAuthenticationMethods(authenticationMethods)) {
      await this.tokens.revoke(issued.refreshToken);
      throw new Error('Issued access-token methods are invalid');
    }

    try {
      await this.sessions.create(
        sessionUuid,
        user,
        authenticationMethods,
        metadata,
      );
    } catch (error) {
      await this.tokens.revoke(issued.refreshToken);
      throw error;
    }

    this.telemetry.recordSignInSuccess();
    const mfaEnrollmentRequired = isPasswordOnlyAuthentication(
      authenticationMethods,
    );
    return {
      tokens: issued,
      familyExpiresAt: context.familyExpiresAt,
      mfaEnrollmentRequired,
      principal: {
        userId: user.userId,
        email: user.email,
        role: {
          roleId: user.role.roleId,
          code: user.role.code,
          name: user.role.name,
        },
        sessionUuid,
        authenticationMethods,
        mfaEnrollmentRequired,
      },
    };
  }

  async refresh(
    refreshToken: string,
    metadata: SessionRequestMetadata = {},
  ): Promise<IssuedBrowserTokens> {
    const before = await this.store.sessionContextForOpaqueToken(refreshToken);

    if (before) {
      const claimedMethods = before.claims?.amr;
      if (
        !isCanonicalAuthenticationMethods(claimedMethods) ||
        !authenticationMethodsMatch(
          claimedMethods,
          before.authenticationMethods,
        )
      ) {
        await this.tokens.revoke(refreshToken);
        this.telemetry.recordRefreshFailure();
        throw new AuthError('refresh_session_invalid');
      }
      if (!isMfaAuthentication(before.authenticationMethods)) {
        await this.tokens.revoke(refreshToken);
        this.telemetry.recordRefreshFailure();
        throw new AuthError('mfa_enrollment_required');
      }
    }

    let tokens: TokenPair;

    try {
      tokens = await this.tokens.refresh(refreshToken);
    } catch (error) {
      this.telemetry.recordRefreshFailure();
      throw error;
    }

    if (!before) {
      throw new AuthError('refresh_token_invalid');
    }

    const successor = await this.store.sessionContextForOpaqueToken(
      tokens.refreshToken,
    );

    if (!successor) {
      await this.tokens.revoke(tokens.refreshToken);
      this.telemetry.recordRefreshFailure();
      throw new Error('Rotated refresh-token family cannot be found');
    }

    const claimedMethods = successor.claims?.amr;

    if (!isCanonicalAuthenticationMethods(claimedMethods)) {
      await this.tokens.revoke(tokens.refreshToken);
      this.telemetry.recordRefreshFailure();
      throw new AuthError('refresh_session_invalid');
    }

    const principal = await this.sessions.authenticate(
      successor.userId,
      before.sessionUuid,
      Number(successor.claims?.ver),
      metadata,
      'refresh',
      claimedMethods,
    );

    if (!principal) {
      await this.tokens.revoke(tokens.refreshToken);
      this.telemetry.recordRefreshFailure();
      throw new AuthError('session_inactive');
    }

    this.telemetry.recordRefreshSuccess();
    return {
      tokens,
      familyExpiresAt: successor.familyExpiresAt,
      principal,
      mfaEnrollmentRequired: false,
    };
  }

  async signOut(
    refreshToken: string | null,
    accessToken: string | null,
    requestId: string = randomUUID(),
  ): Promise<void> {
    if (refreshToken) {
      const original =
        await this.store.sessionContextForOpaqueToken(refreshToken);
      if (original)
        await this.impersonation.end(
          { userId: original.userId, sessionUuid: original.sessionUuid },
          requestId,
          'sign_out',
        );
      await this.tokens.revoke(refreshToken);
    }
    if (accessToken) {
      try {
        const claims = await this.accessTokens.verify(accessToken);
        await this.impersonation.end(
          { userId: Number(claims.sub), sessionUuid: claims.sid },
          requestId,
          'sign_out',
        );
        await this.sessions.revokeIfOwned(
          Number(claims.sub),
          claims.sid,
          'user_sign_out',
        );
      } catch (error) {
        if (!(error instanceof AuthenticationError)) {
          throw error;
        }
      }
    }
    this.telemetry.recordSessionRevocation();
  }

  async signOutAll(userId: number): Promise<void> {
    await this.users.incrementAuthVersion(userId);
    await this.sessions.revokeAll(userId, 'sign_out_all');
    this.telemetry.recordSessionRevocation();
  }

  async completeTemporaryPassword(
    email: string,
    temporaryPassword: string,
    newPassword: string,
  ): Promise<void> {
    const user = await this.users.completeTemporaryPassword(
      email,
      temporaryPassword,
      newPassword,
    );
    await this.sessions.revokeAll(user.userId, 'password_change');
  }

  async changePassword(
    userId: number,
    currentPassword: string,
    newPassword: string,
  ): Promise<void> {
    const user = await this.users.changePassword(
      userId,
      currentPassword,
      newPassword,
    );
    await this.sessions.revokeAll(user.userId, 'password_change');
  }

  async invalidateForMfaChange(userId: number): Promise<void> {
    await this.users.incrementAuthVersion(userId);
    await this.sessions.revokeAll(userId, 'mfa_change');
  }
}
