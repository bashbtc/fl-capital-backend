import { CustomerHistoryService } from './customer-history.service.js';
import { CustomerAuditSnapshotEntity } from '../entity/customer-audit-snapshot.entity.js';
import { AuditContextFactory } from '../../audit/service/audit-context.factory.js';
import { randomUUID } from 'node:crypto';

describe('CustomerHistoryService', () => {
  function fixture() {
    const manager = {
      create: vi.fn((_type: unknown, input: object) => input),
      save: vi.fn(async () => {}),
    };
    const source = {
      transaction: vi.fn(async (work: (manager: unknown) => unknown) =>
        work(manager),
      ),
    };
    const repository = {
      requireCustomer: vi.fn(async () => ({})),
      requireHistorySnapshot: vi.fn(async () => ({
        snapshotId: 'snapshot',
        encryptedChanges: 'ciphertext',
      })),
    };
    const changes = [
      { field: 'email', from: 'old@example.com', to: 'new@example.com' },
    ];
    const privacy = {
      encrypt: vi.fn(() => 'ciphertext'),
      decrypt: vi.fn(() => ({ version: 1, changes })),
    };
    const audit = { append: vi.fn(async () => {}) };
    const context = new AuditContextFactory().fromUser(
      { userId: 1, sessionUuid: randomUUID() },
      randomUUID(),
    );
    return {
      manager,
      repository,
      privacy,
      audit,
      context,
      changes,
      service: new CustomerHistoryService(
        source as never,
        repository as never,
        privacy as never,
        audit as never,
      ),
    };
  }
  it('stores protected snapshots separately from the normal global event payload', async () => {
    const f = fixture();
    await f.service.append(
      f.manager as never,
      12,
      'customer.updated',
      { changedFields: ['email'] },
      f.context,
      f.changes,
    );
    expect(f.manager.create).toHaveBeenCalledWith(
      CustomerAuditSnapshotEntity,
      expect.objectContaining({
        customerId: 12,
        encryptedChanges: 'ciphertext',
        createdBy: 1,
      }),
    );
    expect(f.privacy.encrypt).toHaveBeenCalledWith(
      { version: 1, changes: f.changes },
      expect.stringMatching(/^customer-history:12:/u),
    );
    expect(f.audit.append).toHaveBeenCalledWith(
      expect.objectContaining({
        payloadVersion: 2,
        details: {
          changedFields: ['email'],
          snapshotId: expect.any(String),
          changes: [],
        },
      }),
      f.context,
      f.manager,
    );
    expect(JSON.stringify(f.audit.append.mock.calls)).not.toContain(
      'new@example.com',
    );
  });
  it('does not allocate an empty snapshot for ordinary metadata-only actions', async () => {
    const f = fixture();
    await f.service.append(
      f.manager as never,
      12,
      'customer.wallet_deleted',
      { walletId: 3 },
      f.context,
    );
    expect(f.manager.save).not.toHaveBeenCalled();
    expect(f.audit.append).toHaveBeenCalledWith(
      expect.objectContaining({ payloadVersion: 1 }),
      f.context,
      f.manager,
    );
  });
  it('binds disclosure to the customer/event and requires a successful access audit', async () => {
    const f = fixture();
    expect(await f.service.reveal(12, 'event', f.context)).toEqual({
      changes: f.changes,
    });
    expect(f.repository.requireHistorySnapshot).toHaveBeenCalledWith(
      12,
      'event',
      f.manager,
    );
    expect(f.privacy.decrypt).toHaveBeenCalledWith(
      'ciphertext',
      'customer-history:12:snapshot',
    );
    expect(f.audit.append).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'customer.audit_changes_viewed',
        details: { eventId: 'event' },
      }),
      f.context,
      f.manager,
    );
    f.audit.append.mockRejectedValue(new Error('audit unavailable'));
    await expect(f.service.reveal(12, 'event', f.context)).rejects.toThrow(
      'audit unavailable',
    );
  });
});
