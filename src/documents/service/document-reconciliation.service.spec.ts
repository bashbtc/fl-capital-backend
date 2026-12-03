import { DocumentReconciliationService } from './document-reconciliation.service.js';
import { AuditContextFactory } from '../../audit/service/audit-context.factory.js';
describe('DocumentReconciliationService', () => {
  afterEach(() => vi.useRealTimers());
  it('uses a trusted system identity to retry pending files and keeps running after an individual failure', async () => {
    const repository = {
        recordPendingAttempt: vi.fn(async () => {}),
        pendingFiles: vi.fn(async () => [
          { customerId: 1, documentFileId: 'a' },
          { customerId: 2, documentFileId: 'b' },
        ]),
      },
      documents = {
        finalize: vi
          .fn()
          .mockRejectedValueOnce(new Error('storage offline'))
          .mockResolvedValueOnce({}),
      };
    const service = new DocumentReconciliationService(
      repository as never,
      documents as never,
      new AuditContextFactory(),
    );
    await service.reconcile();
    expect(documents.finalize).toHaveBeenCalledTimes(2);
    expect(repository.recordPendingAttempt.mock.calls).toEqual([['a'], ['b']]);
    expect(documents.finalize).toHaveBeenLastCalledWith(
      2,
      'b',
      expect.objectContaining({
        actorKind: 'system',
        actorId: 'document-reconciliation',
      }),
    );
  });
  it('starts a bounded timer, cancels it on shutdown and contains repository failures', async () => {
    vi.useFakeTimers();
    const repository = {
      pendingFiles: vi.fn().mockRejectedValue(new Error('database offline')),
    };
    const service = new DocumentReconciliationService(
      repository as never,
      { finalize: vi.fn() } as never,
      new AuditContextFactory(),
    );
    service.onModuleInit();
    await vi.advanceTimersByTimeAsync(300000);
    expect(repository.pendingFiles).toHaveBeenCalledTimes(1);
    service.onModuleDestroy();
    await vi.advanceTimersByTimeAsync(300000);
    expect(repository.pendingFiles).toHaveBeenCalledTimes(1);
  });
  it('does not overlap reconciliation batches', async () => {
    let release!: () => void;
    const waiting = new Promise<void>((resolve) => {
      release = resolve;
    });
    const repository = {
      pendingFiles: vi.fn(async () => {
        await waiting;
        return [];
      }),
    };
    const service = new DocumentReconciliationService(
      repository as never,
      { finalize: vi.fn() } as never,
      new AuditContextFactory(),
    );
    const run = service.reconcile();
    await service.reconcile();
    expect(repository.pendingFiles).toHaveBeenCalledTimes(1);
    release();
    await run;
    service.onModuleDestroy();
  });
});
