import { randomUUID } from 'node:crypto';
import { KycService } from './kyc.service.js';
import { CustomerKycCheckEntity } from '../entity/customer-kyc-check.entity.js';
import { CustomerPrivacyService } from '../../customers/service/customer-privacy.service.js';
import { AuditContextFactory } from '../../audit/service/audit-context.factory.js';
import { parseKycConfig } from '../kyc.config.js';
import { KycError } from '../kyc.errors.js';
import type { BeorgClient } from '../provider/beorg.client.js';

describe('KycService', () => {
  function fixture() {
    const config = parseKycConfig({
      BEORG_ENABLED: true,
      BEORG_TOKEN: 'synthetic-token',
      BEORG_MACHINE_UID: 'synthetic-machine',
      BEORG_PROJECT_ID: 'synthetic-project',
    });
    const privacy = new CustomerPrivacyService({
      encryptionKeys: ['synthetic-test-only-encryption-key'],
    });
    const contexts = new AuditContextFactory(),
      context = contexts.fromUser(
        { userId: 1, sessionUuid: randomUUID() },
        randomUUID(),
      );
    const row: CustomerKycCheckEntity = Object.assign(
      new CustomerKycCheckEntity(),
      {
        customerKycCheckId: randomUUID(),
        customerId: 1,
        customerPersonId: 2,
        customerIdentityDocumentId: 3,
        documentFileId: randomUUID(),
        customerVersion: 1,
        personVersion: 1,
        state: 'submitting' as const,
        createdBy: 1,
        createdAt: new Date(),
        leaseUntil: new Date(Date.now() + 120000),
        providerDocumentId: 's-test',
        encryptedReport: null,
        summary: null,
        failureCode: null,
      },
    );
    row.encryptedSnapshot = privacy.encrypt(
      { documentType: 'PASSPORT', fields: { firstName: 'Иван' } },
      `kyc-input:${row.customerKycCheckId}`,
    );
    const manager = {
      create: vi.fn((_type: unknown, input: object) => input),
      findOneByOrFail: vi.fn(async () => ({ code: 'passport' })),
    };
    const source = {
      transaction: vi.fn(async (work: (manager: unknown) => unknown) =>
        work(manager),
      ),
    };
    const repository = {
      require: vi.fn(async () => row),
      create: vi.fn(async (_manager: unknown, value: object) =>
        Object.assign(row, value),
      ),
      list: vi.fn(async () => [row]),
      isCurrent: vi.fn(async () => true),
      fileName: vi.fn(async () => 'test.jpg'),
      claimNext: vi.fn(async () => ({ row, operation: 'submit' })),
      update: vi.fn(async (_manager: unknown, _row: unknown, changes: object) =>
        Object.assign(row, changes),
      ),
      recordExchange: vi.fn(async () => {}),
      exchanges: vi.fn(async () => []),
      requireExchange: vi.fn(),
    };
    const person = {
      customerPersonId: 2,
      version: 1,
      firstName: 'Иван',
      middleName: 'Иванович',
      lastName: 'Тестовый',
    };
    const customers = {
      requireCustomer: vi.fn(async () => ({
        version: 1,
        customerType: 'individual',
        inn: null,
      })),
      requirePerson: vi.fn(async () => person),
      currentIdentity: vi.fn(async () => ({
        customerIdentityDocumentId: 3,
        documentTypeId: 1,
        encryptedDetails: privacy.encrypt(
          {
            issuingCountry: 'Россия',
            birthDate: '1990-01-01',
            series: '4500',
            number: '123456',
          },
          'identity:1:2',
        ),
      })),
    };
    const file = {
      customerPersonId: 2,
      documentFileId: row.documentFileId,
      kind: 'identity',
      state: 'available',
      mimeType: 'image/jpeg',
      sizeBytes: 15000,
      storageKey: randomUUID(),
      sha256: 'hash',
    };
    const documents = { requireFile: vi.fn(async () => file) },
      storage = { load: vi.fn(async () => Buffer.from('scan')) };
    const provider = {
      submit: vi.fn<BeorgClient['submit']>(
        async (_id, _snapshot, _bytes, record) => {
          await record({
            operation: 'submit',
            responseStatus: 200,
            responseBody: '{"document_id":"s-test"}',
            receivedAt: new Date().toISOString(),
            errorCode: null,
            truncated: false,
          });
          return 's-test';
        },
      ),
      result: vi.fn<BeorgClient['result']>(async () => null),
    };
    const audit = { append: vi.fn(async () => {}) };
    const service = new KycService(
      source as never,
      repository as never,
      customers as never,
      documents as never,
      storage as never,
      privacy,
      provider as never,
      audit as never,
      contexts,
      config,
    );
    const input = {
      version: 1,
      personId: 2,
      identityDocumentId: 3,
      fileId: row.documentFileId,
    };
    return {
      service,
      repository,
      customers,
      documents,
      file,
      manager,
      audit,
      provider,
      row,
      context,
      config,
      privacy,
      input,
      storage,
      source,
    };
  }
  it('queues work and its audit under one transaction without calling the provider', async () => {
    const f = fixture();
    expect((await f.service.start(1, f.input, f.context)).state).toBe('queued');
    expect(f.repository.create).toHaveBeenCalledWith(
      f.manager,
      expect.objectContaining({ createdBy: 1, customerPersonId: 2 }),
    );
    expect(f.audit.append).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'customer.kyc_requested' }),
      f.context,
      f.manager,
    );
    expect(f.provider.submit).not.toHaveBeenCalled();
  });
  it('rejects changed customer versions before allocating a paid attempt', async () => {
    const f = fixture();
    await expect(
      f.service.start(1, { ...f.input, version: 2 }, f.context),
    ).rejects.toMatchObject({ code: 'kyc_version_conflict' });
    expect(f.repository.create).not.toHaveBeenCalled();
  });
  it('rejects changed identity revisions', async () => {
    const f = fixture();
    await expect(
      f.service.start(1, { ...f.input, identityDocumentId: 99 }, f.context),
    ).rejects.toMatchObject({ code: 'kyc_version_conflict' });
  });
  it.each([
    { customerPersonId: 99 },
    { kind: 'consent' },
    { state: 'staged' },
    { mimeType: 'text/plain' },
    { sizeBytes: 100 },
    { sizeBytes: 6 * 1024 * 1024 },
  ])(
    'rejects files outside the person, lifecycle or provider limits',
    async (changes) => {
      const f = fixture();
      Object.assign(f.file, changes);
      await expect(
        f.service.start(1, f.input, f.context),
      ).rejects.toMatchObject({ code: 'kyc_file_invalid' });
      expect(f.provider.submit).not.toHaveBeenCalled();
    },
  );
  it('records submission response atomically with audit before changing state', async () => {
    const f = fixture();
    await f.service.processNext();
    expect(f.row.state).toBe('processing');
    expect(f.repository.recordExchange).toHaveBeenCalledWith(
      f.manager,
      expect.objectContaining({
        customerKycCheckId: f.row.customerKycCheckId,
        responseStatus: 200,
        encryptedResponse: expect.not.stringContaining('document_id'),
      }),
    );
    expect(f.audit.append).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'customer.kyc_response_received' }),
      expect.objectContaining({ actorKind: 'service' }),
      f.manager,
    );
  });
  it('leaves unknown submission outcomes blocked when journal persistence fails', async () => {
    const f = fixture();
    f.repository.recordExchange.mockRejectedValueOnce(
      new Error('database offline'),
    );
    await f.service.processNext();
    expect(f.row.state).toBe('uncertain');
    expect(f.row.failureCode).toBe('kyc_submission_uncertain');
    expect(f.provider.submit).toHaveBeenCalledTimes(1);
  });
  it('never sends an obsolete passport snapshot', async () => {
    const f = fixture();
    f.repository.isCurrent.mockResolvedValue(false);
    await f.service.processNext();
    expect(f.row.failureCode).toBe('kyc_version_conflict');
    expect(f.provider.submit).not.toHaveBeenCalled();
  });
  it('recovers expired submission leases as uncertain without resending', async () => {
    const f = fixture();
    f.repository.claimNext.mockResolvedValue({
      row: f.row,
      operation: 'recover',
    });
    await f.service.processNext();
    expect(f.row.state).toBe('uncertain');
    expect(f.provider.submit).not.toHaveBeenCalled();
  });
  it('records explicit provider configuration rejection as failed', async () => {
    const f = fixture();
    f.provider.submit.mockRejectedValue(
      new KycError('kyc_provider_configuration'),
    );
    await f.service.processNext();
    expect(f.row.state).toBe('failed');
  });
  it('polls existing jobs without another submission or automatic final customer decision', async () => {
    const f = fixture();
    f.row.state = 'processing';
    f.repository.claimNext.mockResolvedValue({ row: f.row, operation: 'poll' });
    f.provider.result.mockResolvedValue({
      document_id: 's-test',
      documents: [
        {
          key: 'IDENTITY',
          type: 'PASSPORT',
          data: { FirstName: 'Иван' },
          metadata: {},
        },
      ],
    });
    await f.service.processNext();
    expect(f.row.state).toBe('completed');
    expect(f.row.encryptedReport).not.toContain('Иван');
    expect(f.provider.submit).not.toHaveBeenCalled();
    const report = await f.service.reveal(
      1,
      f.row.customerKycCheckId,
      f.context,
    );
    expect(report.comparisons[0]).toMatchObject({
      entered: 'Иван',
      recognized: 'Иван',
    });
  });
  it('keeps polling unavailable providers but ends timed-out jobs', async () => {
    const f = fixture();
    f.row.state = 'processing';
    f.repository.claimNext.mockResolvedValue({ row: f.row, operation: 'poll' });
    f.provider.result.mockRejectedValue(
      new KycError('kyc_provider_unavailable'),
    );
    await f.service.processNext();
    expect(f.row.state).toBe('processing');
    expect(f.row.failureCode).toBe('kyc_provider_unavailable');
    f.row.createdAt = new Date(0);
    await f.service.processNext();
    expect(f.row.state).toBe('failed');
    expect(f.row.failureCode).toBe('kyc_processing_timeout');
  });
  it('requires investigation before releasing an uncertain submission', async () => {
    const f = fixture();
    await expect(
      f.service.resolve(1, f.row.customerKycCheckId, f.context),
    ).rejects.toMatchObject({ code: 'kyc_version_conflict' });
    f.row.state = 'uncertain';
    await f.service.resolve(1, f.row.customerKycCheckId, f.context);
    expect(f.row.state).toBe('failed');
  });
  it('does not disclose reports before completion or when access audit fails', async () => {
    const f = fixture();
    await expect(
      f.service.reveal(1, f.row.customerKycCheckId, f.context),
    ).rejects.toMatchObject({ code: 'kyc_report_pending' });
    f.row.encryptedReport = f.privacy.encrypt(
      {
        checks: [],
        comparisons: [],
        fields: {},
        snapshot: {},
        fraudDescription: null,
      },
      `kyc-report:${f.row.customerKycCheckId}`,
    );
    f.audit.append.mockRejectedValue(new Error('audit failed'));
    await expect(
      f.service.reveal(1, f.row.customerKycCheckId, f.context),
    ).rejects.toThrow('audit failed');
  });
  it('lists safe attempt metadata without ciphertext or plaintext', async () => {
    const f = fixture(),
      page = await f.service.list(1, 2);
    expect(page.items).toHaveLength(1);
    expect(JSON.stringify(page)).not.toContain(f.row.encryptedSnapshot);
    expect(page.nextCursor).toBeNull();
    expect(await f.service.exchanges(1, f.row.customerKycCheckId)).toEqual({
      items: [],
      nextCursor: null,
    });
  });
  it('does not overlap background runs and cancels the worker timer', async () => {
    vi.useFakeTimers();
    try {
      const f = fixture();
      f.service.onModuleInit();
      await vi.advanceTimersByTimeAsync(1500);
      await f.service.onModuleDestroy();
      const calls = f.repository.claimNext.mock.calls.length;
      await vi.advanceTimersByTimeAsync(3000);
      expect(f.repository.claimNext).toHaveBeenCalledTimes(calls);
    } finally {
      vi.useRealTimers();
    }
  });
});
