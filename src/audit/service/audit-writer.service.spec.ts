import type { EntityManager } from 'typeorm';
import { AuditWriter } from './audit-writer.service.js';
import { AuditContextFactory } from './audit-context.factory.js';
import { AuditEventRegistry } from '../audit-event.registry.js';
import { USER_AUDIT_DEFINITIONS } from '../../users/audit/user-audit.definitions.js';
import type { AuditEventInput } from '../audit.types.js';
const event = {
  action: 'user.blocked',
  payloadVersion: 1,
  resourceId: '2',
  details: {},
  reason: 'Reviewed request',
} as const;
describe('AuditWriter', () => {
  const context = new AuditContextFactory().fromUser(
    { userId: 1, sessionUuid: '8a56ff84-62c8-4075-bad7-201b022a6991' },
    'server-request',
  );
  const manager = {
    queryRunner: { isTransactionActive: true },
  } as EntityManager;
  const repository = { append: vi.fn() };
  const writer = new AuditWriter(
    new AuditEventRegistry(USER_AUDIT_DEFINITIONS),
    repository,
  );
  beforeEach(() => vi.resetAllMocks());
  it('passes the exact business manager and trusted identity to persistence', async () => {
    await writer.append(event, context, manager);
    expect(repository.append).toHaveBeenCalledWith(
      manager,
      expect.objectContaining({
        action: event.action,
        actorKind: 'user',
        actorId: '1',
        actorUserId: 1,
        effectiveUserId: 1,
        resourceType: 'user',
        resourceId: '2',
        actorSessionUuid: context.sessionUuid,
        impersonationSessionUuid: null,
        requestId: 'server-request',
      }),
    );
  });
  it('rejects a manager without an active transaction before writing anything', async () => {
    for (const invalid of [
      undefined,
      {},
      { queryRunner: { isTransactionActive: false } },
    ])
      await expect(
        writer.append(event, context, invalid as EntityManager),
      ).rejects.toThrow('active business transaction');
    expect(repository.append).not.toHaveBeenCalled();
  });
  it('rejects a copied/spoofed context and event identity overrides', async () => {
    await expect(writer.append(event, { ...context }, manager)).rejects.toThrow(
      'Untrusted',
    );
    await expect(
      writer.append(
        { ...event, actorUserId: 99 } as AuditEventInput,
        context,
        manager,
      ),
    ).rejects.toThrow('Unexpected audit field');
    expect(repository.append).not.toHaveBeenCalled();
  });
  it('propagates persistence failure to roll back the owning transaction', async () => {
    const failure = new Error('database unavailable');
    repository.append.mockRejectedValueOnce(failure);
    await expect(writer.append(event, context, manager)).rejects.toBe(failure);
  });
});
