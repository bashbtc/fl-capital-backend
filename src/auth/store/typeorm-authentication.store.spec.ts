import { createHash } from 'node:crypto';
import type { RefreshTokenRecord } from '@nestjs/authentication';
import { TypeormAuthenticationStore } from './typeorm-authentication.store.js';

const NOW = new Date('2026-10-17T00:00:00.000Z');
const FAMILY_EXPIRES_AT = new Date('2026-10-24T00:00:00.000Z');
const TOKEN_EXPIRES_AT = new Date('2026-10-18T00:00:00.000Z');
const SESSION_UUID = '27f0386a-5814-4074-98b9-046fd1d679fb';

describe('TypeormAuthenticationStore', () => {
  it('registers the package contracts and maps refresh-token records', async () => {
    const fixture = createFixture();
    const usedAt = new Date('2026-10-17T00:01:00.000Z');
    fixture.refreshTokens.findByHash.mockResolvedValue({
      tokenHash: 'token-hash',
      createdAt: NOW,
      expiresAt: TOKEN_EXPIRES_AT,
      usedAt,
      family: {
        familyKey: 'family-key',
        userId: 7,
        expiresAt: FAMILY_EXPIRES_AT,
        claims: { sid: SESSION_UUID, amr: ['pwd'] },
      },
    });

    expect(fixture.storage.registerSource).toHaveBeenCalledWith({
      refreshTokens: fixture.store,
      mfa: fixture.store,
    });
    await expect(fixture.store.getRefreshToken('token-hash')).resolves.toEqual({
      id: 'token-hash',
      familyId: 'family-key',
      userId: '7',
      createdAt: NOW,
      expiresAt: TOKEN_EXPIRES_AT,
      familyExpiresAt: FAMILY_EXPIRES_AT,
      usedAt,
      claims: { sid: SESSION_UUID, amr: ['pwd'] },
    });

    fixture.refreshTokens.findByHash.mockResolvedValue(null);
    await expect(
      fixture.store.getRefreshToken('missing'),
    ).resolves.toBeUndefined();
  });

  it('hashes opaque tokens and delegates refresh-token decisions', async () => {
    const fixture = createFixture();
    const context = {
      sessionUuid: SESSION_UUID,
      familyExpiresAt: FAMILY_EXPIRES_AT,
      claims: { sid: SESSION_UUID, amr: ['pwd'] },
    };
    fixture.refreshTokens.findContextByHash.mockResolvedValue(context);
    fixture.refreshTokens.findSessionContextByHash.mockResolvedValue(context);
    fixture.refreshTokens.consumeIfUnused.mockResolvedValue(true);
    fixture.refreshTokens.familyIsUnavailable.mockResolvedValue(false);

    await expect(
      fixture.store.contextForOpaqueToken('opaque-token'),
    ).resolves.toBe(context);
    expect(fixture.refreshTokens.findContextByHash).toHaveBeenCalledWith(
      createHash('sha256').update('opaque-token').digest('base64url'),
    );
    await expect(
      fixture.store.sessionContextForOpaqueToken('opaque-token'),
    ).resolves.toBe(context);
    expect(fixture.refreshTokens.findSessionContextByHash).toHaveBeenCalledWith(
      createHash('sha256').update('opaque-token').digest('base64url'),
    );
    await expect(
      fixture.store.markRefreshTokenUsed('token-hash', NOW),
    ).resolves.toBe(true);
    await fixture.store.revokeRefreshTokenFamily('family-key');
    expect(fixture.sessions.revokeFamily).toHaveBeenCalledWith(
      'family-key',
      expect.any(Date),
      'token_revoked',
    );
    await expect(
      fixture.store.isRefreshTokenFamilyRevoked('family-key'),
    ).resolves.toBe(false);
  });

  it('validates and saves refresh-token records', async () => {
    const fixture = createFixture();
    const record = refreshRecord();

    await fixture.store.saveRefreshToken(record);
    expect(fixture.refreshTokens.saveIssuedToken).toHaveBeenCalledWith(
      record,
      7,
      SESSION_UUID,
    );

    await expect(
      fixture.store.saveRefreshToken({ ...record, userId: 'invalid' }),
    ).rejects.toThrow('Refresh-token userId must be a positive integer');
    await expect(
      fixture.store.saveRefreshToken({ ...record, claims: {} }),
    ).rejects.toThrow('Refresh-token claims must include sid');
  });

  it('revokes every user family through the shared session repository', async () => {
    const fixture = createFixture();

    await fixture.store.revokeUserRefreshTokens('7');
    expect(fixture.sessions.revokeAllForUser).toHaveBeenCalledWith(
      7,
      expect.any(Date),
      'sign_out_all',
    );

    await fixture.store.revokeUserRefreshTokens('invalid');
    expect(fixture.sessions.revokeAllForUser).toHaveBeenCalledTimes(1);
  });

  it('maps and persists TOTP state through its repositories', async () => {
    const fixture = createFixture();
    fixture.mfaAuthenticators.findByUserId.mockResolvedValue({
      secret: 'sealed',
      confirmed: true,
      pendingSecret: 'pending',
      lastUsedStep: '42',
    });

    await expect(fixture.store.getTotp('7')).resolves.toEqual({
      secret: 'sealed',
      confirmed: true,
      pendingSecret: 'pending',
      lastUsedStep: 42,
    });
    await fixture.store.saveTotp('7', {
      secret: 'next',
      confirmed: false,
    });
    expect(
      fixture.mfaAuthenticators.savePreservingClaimedStep,
    ).toHaveBeenCalledWith(7, { secret: 'next', confirmed: false });
    await fixture.store.saveTotp('7', null);
    expect(fixture.mfaAuthenticators.retireActiveForUser).toHaveBeenCalledWith(
      7,
    );
    fixture.mfaAuthenticators.claimNewerStep.mockResolvedValue(true);
    await expect(fixture.store.claimTotpStep('7', 43)).resolves.toBe(true);

    fixture.mfaAuthenticators.findByUserId.mockResolvedValue(null);
    await expect(fixture.store.getTotp('7')).resolves.toBeUndefined();
  });

  it('delegates MFA failure tracking and keeps recovery codes disabled', async () => {
    const fixture = createFixture();
    fixture.mfaFailures.recordAndCountWithinWindow.mockResolvedValue(2);
    fixture.mfaFailures.countWithinWindow.mockResolvedValue(1);

    await expect(
      fixture.store.recordMfaFailure('7', 60_000, NOW.getTime()),
    ).resolves.toBe(2);
    await expect(
      fixture.store.countMfaFailures('7', 60_000, NOW.getTime()),
    ).resolves.toBe(1);
    await fixture.store.clearMfaFailures('7');
    expect(fixture.mfaFailures.clearActiveForUser).toHaveBeenCalledWith(7);

    await expect(
      fixture.store.saveRecoveryCodes('7', []),
    ).resolves.toBeUndefined();
    await expect(
      fixture.store.saveRecoveryCodes('7', ['hash']),
    ).rejects.toThrow('MFA recovery codes are disabled');
    await expect(fixture.store.consumeRecoveryCode('7', 'hash')).resolves.toBe(
      false,
    );
    await expect(fixture.store.countRecoveryCodes('7')).resolves.toBe(0);
  });
});

function refreshRecord(): RefreshTokenRecord {
  return {
    id: 'token-hash',
    familyId: 'family-key',
    userId: '7',
    createdAt: NOW,
    expiresAt: TOKEN_EXPIRES_AT,
    familyExpiresAt: FAMILY_EXPIRES_AT,
    claims: { sid: SESSION_UUID, amr: ['pwd'] },
  };
}

function createFixture() {
  const refreshTokens = {
    findByHash: vi.fn(),
    findContextByHash: vi.fn(),
    findSessionContextByHash: vi.fn(),
    saveIssuedToken: vi.fn().mockResolvedValue(undefined),
    consumeIfUnused: vi.fn(),
    familyIsUnavailable: vi.fn(),
  };
  const mfaAuthenticators = {
    findByUserId: vi.fn(),
    retireActiveForUser: vi.fn().mockResolvedValue(undefined),
    savePreservingClaimedStep: vi.fn().mockResolvedValue(undefined),
    claimNewerStep: vi.fn(),
  };
  const mfaFailures = {
    recordAndCountWithinWindow: vi.fn(),
    countWithinWindow: vi.fn(),
    clearActiveForUser: vi.fn().mockResolvedValue(undefined),
  };
  const sessions = {
    revokeFamily: vi.fn().mockResolvedValue(true),
    revokeAllForUser: vi.fn().mockResolvedValue(true),
  };
  const storage = { registerSource: vi.fn() };
  const store = new TypeormAuthenticationStore(
    refreshTokens as never,
    mfaAuthenticators as never,
    mfaFailures as never,
    sessions as never,
    storage as never,
  );
  return {
    store,
    refreshTokens,
    mfaAuthenticators,
    mfaFailures,
    sessions,
    storage,
  };
}
