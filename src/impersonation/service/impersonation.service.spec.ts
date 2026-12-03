import type { EntityManager } from 'typeorm';
import type { AuthPrincipal } from '../../auth/auth.types.js';
import { AuditContextFactory } from '../../audit/service/audit-context.factory.js';
import { ImpersonationService } from './impersonation.service.js';
import type { LockedImpersonation } from '../repository/impersonation.repository.js';

const principal: AuthPrincipal = {
  userId: 1,
  email: 'admin@example.com',
  role: { roleId: 1, code: 'administrator', name: 'Administrator' },
  sessionUuid: '8a56ff84-62c8-4075-bad7-201b022a6991',
  authenticationMethods: ['pwd', 'mfa'],
  mfaEnrollmentRequired: false,
};
const modeId = '019535d9-3df7-79fb-b466-fa907fa17f9e';

function fixture(pending = true) {
  const actor = {
    ...principal,
    status: 'active',
    authVersion: 3,
    mustChangePassword: false,
    deletedAt: null,
  };
  const target = {
    ...actor,
    userId: 2,
    email: 'user@example.com',
    authVersion: 5,
    role: { roleId: 2, code: 'user', name: 'User' },
  };
  const mode = {
    impersonationSessionId: modeId,
    actorUserId: 1,
    targetUserId: 2,
    actorSessionUuid: principal.sessionUuid,
    actorAuthVersion: 3,
    targetAuthVersion: 5,
    createdAt: new Date(),
    expiresAt: new Date(Date.now() + 900000),
    endedAt: null,
    endReason: null,
    returnedAt: null,
  };
  const locked = {
    actor,
    target,
    mode: pending ? mode : null,
    session: {
      ...principal,
      authVersion: 3,
      revokedAt: null,
      expiresAt: new Date(Date.now() + 3600000),
    },
    family: { revokedAt: null, expiresAt: new Date(Date.now() + 3600000) },
  } as unknown as LockedImpersonation;
  const manager = {
    queryRunner: { isTransactionActive: true },
  } as EntityManager;
  const repository = {
    pending: vi.fn(async () => locked.mode),
    withSession: vi.fn(
      async (
        _actor: number,
        _sid: string,
        _target: number | undefined,
        run: (
          manager: EntityManager,
          locked: LockedImpersonation,
        ) => Promise<unknown>,
      ) => run(manager, locked),
    ),
    create: vi.fn(async (_manager: unknown, input: object) => ({
      ...mode,
      ...input,
    })),
    save: vi.fn().mockResolvedValue(undefined),
    activeBatch: vi.fn().mockResolvedValue([]),
  };
  const audit = { append: vi.fn().mockResolvedValue(undefined) };
  const service = new ImpersonationService(
    repository as never,
    audit as never,
    new AuditContextFactory(),
  );
  return { service, repository, audit, locked, mode, manager, actor, target };
}

describe('ImpersonationService', () => {
  it('scans beyond the first batch so healthy modes cannot starve later expirations', async () => {
    const f = fixture();
    f.repository.activeBatch
      .mockResolvedValueOnce(Array.from({ length: 100 }, () => f.mode))
      .mockResolvedValueOnce([]);
    await f.service.runCleanup();
    expect(f.repository.activeBatch).toHaveBeenNthCalledWith(2, modeId);
    expect(f.repository.withSession).toHaveBeenCalledTimes(100);
  });
  it('rejects stale expected contexts instead of replaying actions as another identity', async () => {
    const f = fixture(false);
    await expect(
      f.service.resolve(principal, 'read', 'server', modeId),
    ).rejects.toMatchObject({
      code: 'impersonation_context_changed',
    });
    await expect(
      fixture().service.resolve(principal, 'control', 'server', 'another-mode'),
    ).rejects.toMatchObject({
      code: 'impersonation_context_changed',
    });
  });
  it('starts without an extra challenge or reason and preserves the original session', async () => {
    const f = fixture(false);
    const result = await f.service.start(principal, 2, 'server-request');
    expect(result).toMatchObject({
      userId: 2,
      sessionUuid: principal.sessionUuid,
      role: { code: 'user' },
      impersonation: { actorUserId: 1, targetUserId: 2, ended: false },
    });
    expect(f.repository.create).toHaveBeenCalledWith(
      f.manager,
      expect.objectContaining({ actorAuthVersion: 3, targetAuthVersion: 5 }),
    );
    expect(f.audit.append).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'impersonation.started' }),
      expect.objectContaining({
        userId: 1,
        effectiveUserId: 2,
        impersonationSessionUuid: modeId,
      }),
      f.manager,
    );
    expect(
      f.locked.mode!.expiresAt.getTime() - f.locked.mode!.createdAt.getTime(),
    ).toBeLessThanOrEqual(900000);
  });
  it.each(['role', 'mfa'] as const)(
    'rejects an ineligible initiating %s',
    async (kind) => {
      const f = fixture(false);
      await expect(
        f.service.start(
          {
            ...principal,
            ...(kind === 'role'
              ? { role: { ...principal.role, code: 'user' as const } }
              : { authenticationMethods: ['pwd'] as const }),
          },
          2,
          'server',
        ),
      ).rejects.toThrow('impersonation_administrator_required');
      expect(f.repository.create).not.toHaveBeenCalled();
    },
  );
  it('rejects nesting, ineligible original sessions and target administrators', async () => {
    await expect(
      fixture().service.start(principal, 2, 'server'),
    ).rejects.toThrow('impersonation_already_active');
    const revoked = fixture(false);
    revoked.locked.session!.revokedAt = new Date();
    await expect(revoked.service.start(principal, 2, 'server')).rejects.toThrow(
      'impersonation_actor_ineligible',
    );
    const adminTarget = fixture(false);
    adminTarget.locked.target!.role.code = 'administrator';
    await expect(
      adminTarget.service.start(principal, 2, 'server'),
    ).rejects.toThrow('impersonation_target_ineligible');
  });
  it('keeps ordinary sessions unchanged and constrains an active context to opted-in routes', async () => {
    expect(
      await fixture(false).service.resolve(principal, undefined, 'server'),
    ).toBe(principal);
    const f = fixture();
    await expect(
      f.service.resolve(principal, undefined, 'server'),
    ).rejects.toThrow('impersonation_operation_forbidden');
    expect((await f.service.resolve(principal, 'read', 'server')).userId).toBe(
      2,
    );
    expect(await f.service.resolve(principal, 'control', 'server')).toBe(
      principal,
    );
  });
  it('records a real administrator action with the supplied read transaction', async () => {
    const f = fixture();
    const effective = await f.service.resolve(principal, 'read', 'server');
    const load = vi.fn().mockResolvedValue(['actual-session']);
    expect(await f.service.sessionRead(effective, 'server', load)).toEqual([
      'actual-session',
    ]);
    expect(load).toHaveBeenCalledWith(f.manager);
    expect(f.audit.append).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'session.listed', details: {} }),
      expect.objectContaining({ userId: 1, effectiveUserId: 2 }),
      f.manager,
    );
  });
  it('expires once as a system actor and requires an explicit return', async () => {
    const f = fixture();
    f.mode.expiresAt = new Date(Date.now() - 1);
    await expect(
      f.service.resolve(principal, 'read', 'server'),
    ).rejects.toMatchObject({
      code: 'impersonation_inactive',
    });
    await expect(
      f.service.resolve(principal, 'read', 'server'),
    ).rejects.toThrow('impersonation_inactive');
    expect(
      (await f.service.resolve(principal, 'identity', 'server')).impersonation
        ?.ended,
    ).toBe(true);
    expect(f.audit.append).toHaveBeenCalledTimes(1);
    expect(f.audit.append).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'impersonation.expired',
        details: { initiatingAdministratorId: 1 },
      }),
      expect.objectContaining({ actorKind: 'system', effectiveUserId: 2 }),
      f.manager,
    );
    await f.service.end(principal, 'server');
    expect(f.locked.mode!.returnedAt).toBeInstanceOf(Date);
    expect(f.audit.append).toHaveBeenCalledTimes(1);
  });
  it.each(['actor', 'target'] as const)(
    'revokes when the %s security version changes',
    async (account) => {
      const f = fixture();
      f.locked[account]!.authVersion++;
      await f.service.resolve(principal, 'identity', 'server');
      expect(f.audit.append).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'impersonation.revoked' }),
        expect.objectContaining({ actorKind: 'system' }),
        f.manager,
      );
    },
  );
  it('ends manually as the original administrator and is idempotent after return', async () => {
    const f = fixture();
    await f.service.end(principal, 'server');
    expect(f.audit.append).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'impersonation.ended' }),
      expect.objectContaining({ userId: 1, effectiveUserId: 2 }),
      f.manager,
    );
    f.locked.mode = null;
    await f.service.end(principal, 'server');
    expect(f.audit.append).toHaveBeenCalledTimes(1);
  });
  it('fails closed before executing a read when the mode ended or its target changed', async () => {
    const f = fixture();
    const effective = await f.service.resolve(principal, 'read', 'server');
    f.locked.mode!.targetUserId = 3;
    const load = vi.fn();
    await expect(
      f.service.sessionRead(effective, 'server', load),
    ).rejects.toThrow('impersonation_inactive');
    await expect(
      f.service.sessionRead(principal, 'server', load),
    ).rejects.toThrow('impersonation_context_required');
    expect(load).not.toHaveBeenCalled();
  });
  it('propagates audit failures instead of returning an unaudited success', async () => {
    const f = fixture(false);
    const failure = new Error('audit failed');
    f.audit.append.mockRejectedValue(failure);
    await expect(f.service.start(principal, 2, 'server')).rejects.toBe(failure);
  });
  it('cleans inactive contexts and stops its background timer', async () => {
    const f = fixture();
    f.repository.activeBatch.mockResolvedValue([f.mode]);
    f.mode.expiresAt = new Date(Date.now() - 1);
    await f.service.runCleanup();
    expect(f.mode.endReason).toBe('expired');
    f.service.onApplicationBootstrap();
    f.service.onApplicationShutdown();
  });
});
