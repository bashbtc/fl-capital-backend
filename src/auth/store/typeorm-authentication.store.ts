import { Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import {
  AuthenticationStorage,
  type MfaStore,
  type RefreshTokenRecord,
  type RefreshTokenStore,
  type TotpRecord,
} from '@nestjs/authentication';
import { SessionRepository } from '../../sessions/repository/session.repository.js';
import { MfaAuthenticatorRepository } from '../repository/mfa-authenticator.repository.js';
import { MfaFailureRepository } from '../repository/mfa-failure.repository.js';
import { RefreshTokenRepository } from '../repository/refresh-token.repository.js';

@Injectable()
export class TypeormAuthenticationStore implements RefreshTokenStore, MfaStore {
  constructor(
    private readonly refreshTokens: RefreshTokenRepository,
    private readonly mfaAuthenticators: MfaAuthenticatorRepository,
    private readonly mfaFailures: MfaFailureRepository,
    private readonly sessions: SessionRepository,
    storage: AuthenticationStorage,
  ) {
    storage.registerSource({ refreshTokens: this, mfa: this });
  }

  async getRefreshToken(id: string): Promise<RefreshTokenRecord | undefined> {
    const token = await this.refreshTokens.findByHash(id);

    if (!token) {
      return undefined;
    }

    return {
      id: token.tokenHash,
      familyId: token.family.familyKey,
      userId: String(token.family.userId),
      createdAt: token.createdAt,
      expiresAt: token.expiresAt,
      familyExpiresAt: token.family.expiresAt,
      ...(token.usedAt ? { usedAt: token.usedAt } : {}),
      ...(token.family.claims ? { claims: token.family.claims } : {}),
    };
  }

  contextForOpaqueToken(token: string) {
    const tokenHash = createHash('sha256').update(token).digest('base64url');
    return this.refreshTokens.findContextByHash(tokenHash);
  }

  sessionContextForOpaqueToken(token: string) {
    const tokenHash = createHash('sha256').update(token).digest('base64url');
    return this.refreshTokens.findSessionContextByHash(tokenHash);
  }

  async saveRefreshToken(record: RefreshTokenRecord): Promise<void> {
    const userId = Number(record.userId);
    const sessionUuid = record.claims?.sid;

    if (!Number.isSafeInteger(userId) || userId < 1) {
      throw new TypeError('Refresh-token userId must be a positive integer');
    }

    if (typeof sessionUuid !== 'string') {
      throw new TypeError('Refresh-token claims must include sid');
    }

    await this.refreshTokens.saveIssuedToken(record, userId, sessionUuid);
  }

  markRefreshTokenUsed(id: string, at: Date): Promise<boolean> {
    return this.refreshTokens.consumeIfUnused(id, at);
  }

  async revokeRefreshTokenFamily(familyId: string): Promise<void> {
    await this.sessions.revokeFamily(familyId, new Date(), 'token_revoked');
  }

  isRefreshTokenFamilyRevoked(familyId: string): Promise<boolean> {
    return this.refreshTokens.familyIsUnavailable(familyId, new Date());
  }

  async revokeUserRefreshTokens(userId: string): Promise<void> {
    const parsedUserId = Number(userId);

    if (!Number.isSafeInteger(parsedUserId) || parsedUserId < 1) {
      return;
    }

    await this.sessions.revokeAllForUser(
      parsedUserId,
      new Date(),
      'sign_out_all',
    );
  }

  async getTotp(userId: string): Promise<TotpRecord | undefined> {
    const authenticator = await this.mfaAuthenticators.findByUserId(
      Number(userId),
    );

    if (!authenticator?.secret) {
      return undefined;
    }

    return {
      secret: authenticator.secret,
      confirmed: authenticator.confirmed,
      ...(authenticator.pendingSecret
        ? { pendingSecret: authenticator.pendingSecret }
        : {}),
      ...(authenticator.lastUsedStep !== null
        ? { lastUsedStep: Number(authenticator.lastUsedStep) }
        : {}),
    };
  }

  async saveTotp(userId: string, record: TotpRecord | null): Promise<void> {
    const parsedUserId = Number(userId);

    if (record === null) {
      await this.mfaAuthenticators.retireActiveForUser(parsedUserId);
      return;
    }

    await this.mfaAuthenticators.savePreservingClaimedStep(
      parsedUserId,
      record,
    );
  }

  claimTotpStep(userId: string, step: number): Promise<boolean> {
    return this.mfaAuthenticators.claimNewerStep(Number(userId), step);
  }

  async saveRecoveryCodes(_userId: string, hashes: string[]): Promise<void> {
    if (hashes.length > 0) {
      throw new Error('MFA recovery codes are disabled');
    }
  }

  async consumeRecoveryCode(_userId: string, _hash: string): Promise<boolean> {
    return false;
  }

  async countRecoveryCodes(_userId: string): Promise<number> {
    return 0;
  }

  recordMfaFailure(
    userId: string,
    windowMs: number,
    now: number,
  ): Promise<number> {
    return this.mfaFailures.recordAndCountWithinWindow(
      Number(userId),
      windowMs,
      now,
    );
  }

  countMfaFailures(
    userId: string,
    windowMs: number,
    now: number,
  ): Promise<number> {
    return this.mfaFailures.countWithinWindow(Number(userId), windowMs, now);
  }

  async clearMfaFailures(userId: string): Promise<void> {
    await this.mfaFailures.clearActiveForUser(Number(userId));
  }
}
