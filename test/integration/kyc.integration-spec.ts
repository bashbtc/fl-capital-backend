import { randomBytes, randomUUID, createHash } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { plainToInstance } from 'class-transformer';
import type { DataSource } from 'typeorm';
import { createTestDataSource } from '../database/test-data-source.js';
import {
  startPostgresTestContainer,
  type StartedTestDatabase,
} from '../database/postgres-test-container.js';
import { resetAuthDatabase } from '../database/reset-auth-database.js';
import { createTestUser } from '../fixtures/user.fixture.js';
import { CustomersService } from '../../src/customers/service/customers.service.js';
import { CustomerRepository } from '../../src/customers/repository/customer.repository.js';
import { CustomerPrivacyService } from '../../src/customers/service/customer-privacy.service.js';
import { CustomerHistoryService } from '../../src/customers/service/customer-history.service.js';
import { CreateCustomerDto } from '../../src/customers/dto/customer-input.dto.js';
import { CustomerReviewEntity } from '../../src/customers/entity/customer-review.entity.js';
import { CUSTOMER_AUDIT_DEFINITIONS } from '../../src/customers/audit/customer-audit.definitions.js';
import { KYC_AUDIT_DEFINITIONS } from '../../src/kyc/kyc-audit.definitions.js';
import { AuditWriter } from '../../src/audit/service/audit-writer.service.js';
import { AuditEventRegistry } from '../../src/audit/audit-event.registry.js';
import { AuditRepository } from '../../src/audit/repository/audit.repository.js';
import { AuditContextFactory } from '../../src/audit/service/audit-context.factory.js';
import { AuditEventEntity } from '../../src/audit/entity/audit-event.entity.js';
import type { UserAuditContext } from '../../src/audit/audit.types.js';
import { DocumentRepository } from '../../src/documents/repository/document.repository.js';
import { DocumentStorageService } from '../../src/documents/service/document-storage.service.js';
import { DocumentFileEntity } from '../../src/documents/entity/document-file.entity.js';
import { KycRepository } from '../../src/kyc/repository/kyc.repository.js';
import { KycService } from '../../src/kyc/service/kyc.service.js';
import { BeorgClient } from '../../src/kyc/provider/beorg.client.js';
import { parseKycConfig } from '../../src/kyc/kyc.config.js';
import { KycError } from '../../src/kyc/kyc.errors.js';
import { CustomerKycCheckEntity } from '../../src/kyc/entity/customer-kyc-check.entity.js';
import { CustomerKycExchangeEntity } from '../../src/kyc/entity/customer-kyc-exchange.entity.js';

describe('persisted KYC attempts, response journal and audit', () => {
  afterEach(() => vi.restoreAllMocks());
  let database: StartedTestDatabase,
    source: DataSource,
    runtime: DataSource,
    directory: string,
    customers: CustomersService,
    service: KycService,
    writer: AuditWriter,
    provider: BeorgClient,
    context: UserAuditContext,
    storage: DocumentStorageService;
  const privacy = new CustomerPrivacyService({
    encryptionKeys: ['synthetic-kyc-test-encryption-key'],
  });
  const config = parseKycConfig({
    BEORG_ENABLED: true,
    BEORG_TOKEN: 'synthetic-token',
    BEORG_MACHINE_UID: 'synthetic-machine',
    BEORG_PROJECT_ID: 'synthetic-project',
  });
  beforeAll(async () => {
    database = await startPostgresTestContainer();
    source = createTestDataSource(database.getConnectionUri());
    await source.initialize();
    await source.runMigrations();
    const password = randomBytes(32).toString('hex');
    await source.query(
      `CREATE ROLE kyc_test_runtime LOGIN PASSWORD '${password}' IN ROLE flcapital_runtime`,
    );
    const url = new URL(database.getConnectionUri());
    url.username = 'kyc_test_runtime';
    url.password = password;
    runtime = createTestDataSource(url.toString());
    await runtime.initialize();
    directory = await mkdtemp(join(tmpdir(), 'kyc-integration-'));
    storage = new DocumentStorageService({ storagePath: directory });
    writer = new AuditWriter(
      new AuditEventRegistry([
        ...CUSTOMER_AUDIT_DEFINITIONS,
        ...KYC_AUDIT_DEFINITIONS,
      ]),
      new AuditRepository(),
    );
    const repository = new CustomerRepository(runtime);
    customers = new CustomersService(
      runtime,
      repository,
      new CustomerHistoryService(runtime, repository, privacy, writer),
      privacy,
    );
    provider = new BeorgClient(config);
    service = new KycService(
      runtime,
      new KycRepository(runtime),
      repository,
      new DocumentRepository(runtime),
      storage,
      privacy,
      provider,
      writer,
      new AuditContextFactory(),
      config,
    );
  });
  beforeEach(async () => {
    await resetAuthDatabase(source);
    const user = await createTestUser(source, { roleCode: 'administrator' });
    context = new AuditContextFactory().fromUser(
      { userId: user.userId, sessionUuid: randomUUID() },
      randomUUID(),
    );
  });
  afterAll(async () => {
    await service?.onModuleDestroy();
    await runtime?.destroy();
    await source?.destroy();
    await database?.stop();
    if (directory) await rm(directory, { recursive: true, force: true });
  });
  async function fixture() {
    const card = await customers.create(
      plainToInstance(CreateCustomerDto, {
        customerType: 'individual',
        firstName: 'Иван',
        middleName: 'Иванович',
        lastName: 'Тестовый',
        email: randomUUID() + '@example.com',
        phone: '+79001234567',
        telegram: '@kyc_test',
        inn: '123456789012',
      }),
      context,
    );
    const person = card.persons[0]!;
    const identity = await customers.updateIdentity(
      card.customerId,
      person.customerPersonId,
      {
        version: person.version,
        documentTypeId: 1,
        birthDate: '1990-01-02',
        citizenship: 'Россия',
        address: 'Тестовый адрес',
        series: '4500',
        number: '123456',
        issuedAt: '2010-01-02',
        issuedBy: 'Тестовый орган',
        issuingCountry: 'Россия',
      },
      context,
    );
    const bytes = Buffer.alloc(12000, 1),
      key = randomUUID();
    await storage.stage(key, bytes);
    await storage.finalize(key);
    const file = await source.manager.save(
      source.manager.create(DocumentFileEntity, {
        customerId: card.customerId,
        customerPersonId: person.customerPersonId,
        kind: 'identity',
        originalName: 'synthetic-passport.jpg',
        mimeType: 'image/jpeg',
        sizeBytes: bytes.length,
        sha256: createHash('sha256').update(bytes).digest('hex'),
        storageKey: key,
        state: 'available',
        createdBy: context.userId,
      }),
    );
    const input = {
      version: card.version,
      personId: person.customerPersonId,
      identityDocumentId: identity.customerIdentityDocumentId,
      fileId: file.documentFileId,
    };
    return { card, person, input, file };
  }
  async function due(id: string) {
    await source.manager.update(
      CustomerKycCheckEntity,
      { customerKycCheckId: id },
      {
        lastAttemptAt: new Date(0),
        nextAttemptAt: new Date(0),
        leaseUntil: null,
      },
    );
  }
  it('rolls back both the queued attempt and audit when the audit write fails', async () => {
    const f = await fixture();
    vi.spyOn(writer, 'append').mockRejectedValueOnce(
      new Error('audit rejected'),
    );
    await expect(
      service.start(f.card.customerId, f.input, context),
    ).rejects.toThrow('audit rejected');
    expect(await source.manager.count(CustomerKycCheckEntity)).toBe(0);
    expect(
      await source.manager.countBy(AuditEventEntity, {
        action: 'customer.kyc_requested',
      }),
    ).toBe(0);
  });
  it('serializes concurrent starts and classifies only its active-attempt constraint', async () => {
    const f = await fixture(),
      results = await Promise.allSettled([
        service.start(f.card.customerId, f.input, context),
        service.start(f.card.customerId, f.input, context),
      ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(results.find((r) => r.status === 'rejected')).toMatchObject({
      reason: { code: 'kyc_check_active' },
    });
    expect(
      await source.manager.countBy(AuditEventEntity, {
        action: 'customer.kyc_requested',
      }),
    ).toBe(1);
  });
  it('persists every provider response encrypted and permits another explicit attempt after completion', async () => {
    const f = await fixture(),
      first = await service.start(f.card.customerId, f.input, context);
    vi.spyOn(provider, 'submit').mockImplementation(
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
    );
    const pending = vi
      .spyOn(provider, 'result')
      .mockImplementation(async (_id, record) => {
        await record({
          operation: 'result',
          responseStatus: 425,
          responseBody: 'not ready',
          receivedAt: new Date().toISOString(),
          errorCode: null,
          truncated: false,
        });
        return null;
      });
    await service.processNext();
    await due(first.checkId);
    await service.processNext();
    expect(
      (await service.list(f.card.customerId, f.person.customerPersonId))
        .items[0]?.state,
    ).toBe('processing');
    const raw = {
      document_id: 's-test',
      documents: [
        {
          key: 'IDENTITY',
          type: 'PASSPORT',
          broken: true,
          data: { FirstName: 'Иван' },
          metadata: {
            verifications: { status: 0, bad_fields: [] },
            check_result: { details: { logic: { status: 'Approved' } } },
            fraud_check: { fraud: 0, error_code: 0, comment: 'Good' },
            external_integrations: { gosuslugi: { status: 3 } },
          },
        },
      ],
    };
    pending.mockImplementation(async (_id, record) => {
      await record({
        operation: 'result',
        responseStatus: 200,
        responseBody: JSON.stringify(raw),
        receivedAt: new Date().toISOString(),
        errorCode: null,
        truncated: false,
      });
      return raw;
    });
    await due(first.checkId);
    await service.processNext();
    const stored = await source.manager.findOneByOrFail(
      CustomerKycCheckEntity,
      { customerKycCheckId: first.checkId },
    );
    expect(stored.state).toBe('completed');
    expect(stored.encryptedReport).not.toContain('Иван');
    const exchanges = await service.exchanges(f.card.customerId, first.checkId);
    expect(exchanges.items).toHaveLength(3);
    const storedExchange = await source.manager.findOneByOrFail(
      CustomerKycExchangeEntity,
      { customerKycExchangeId: exchanges.items[0]!.exchangeId },
    );
    expect(storedExchange.encryptedResponse).not.toContain('FirstName');
    const revealed = await service.revealExchange(
      f.card.customerId,
      first.checkId,
      storedExchange.customerKycExchangeId,
      context,
    );
    expect(JSON.parse(revealed.responseBody!)).toEqual(raw);
    expect(
      (await service.reveal(f.card.customerId, first.checkId, context)).checks,
    ).toContainEqual({ code: 'gosuslugi', status: 'unavailable' });
    expect(await source.manager.count(CustomerReviewEntity)).toBe(0);
    const second = await service.start(f.card.customerId, f.input, context);
    expect(second.checkId).not.toBe(first.checkId);
    expect(
      (await service.list(f.card.customerId, f.person.customerPersonId)).items,
    ).toHaveLength(2);
    await expect(
      runtime.manager.update(
        CustomerKycCheckEntity,
        { customerKycCheckId: first.checkId },
        { failureCode: 'changed' },
      ),
    ).rejects.toThrow('immutable');
    expect(
      await source.manager.countBy(AuditEventEntity, {
        action: 'customer.kyc_response_received',
      }),
    ).toBe(3);
    expect(
      await source.manager.countBy(AuditEventEntity, {
        action: 'customer.kyc_response_viewed',
      }),
    ).toBe(1);
  });
  it('rolls back a response journal write when its audit fails and blocks unsafe resubmission', async () => {
    const f = await fixture();
    await service.start(f.card.customerId, f.input, context);
    vi.spyOn(provider, 'submit').mockImplementation(
      async (_id, _snapshot, _bytes, record) => {
        await record({
          operation: 'submit',
          responseStatus: 200,
          responseBody: '{"document_id":"s-accepted"}',
          receivedAt: new Date().toISOString(),
          errorCode: null,
          truncated: false,
        });
        return 's-accepted';
      },
    );
    const append = writer.append.bind(writer);
    vi.spyOn(writer, 'append').mockImplementation(async (...args) => {
      if (args[0].action === 'customer.kyc_response_received')
        throw new Error('audit response rejected');
      await append(...args);
    });
    await service.processNext();
    expect(await source.manager.count(CustomerKycExchangeEntity)).toBe(0);
    expect(
      (await service.list(f.card.customerId, f.person.customerPersonId))
        .items[0]?.state,
    ).toBe('uncertain');
    await expect(
      service.start(f.card.customerId, f.input, context),
    ).rejects.toMatchObject({ code: 'kyc_check_active' });
  });
  it('retains HTTP 402 body and failure after the provider rejects a configured option', async () => {
    const f = await fixture(),
      check = await service.start(f.card.customerId, f.input, context);
    vi.spyOn(provider, 'submit').mockImplementation(
      async (_id, _snapshot, _bytes, record) => {
        await record({
          operation: 'submit',
          responseStatus: 402,
          responseBody: '{"error":{"type":"Payment Required"}}',
          receivedAt: new Date().toISOString(),
          errorCode: 'kyc_provider_configuration',
          truncated: false,
        });
        throw new KycError('kyc_provider_configuration');
      },
    );
    await service.processNext();
    expect(
      (await service.list(f.card.customerId, f.person.customerPersonId))
        .items[0],
    ).toMatchObject({
      state: 'failed',
      errorCode: 'kyc_provider_configuration',
    });
    expect(
      (await service.exchanges(f.card.customerId, check.checkId)).items[0],
    ).toMatchObject({ responseStatus: 402 });
    expect(
      (await service.start(f.card.customerId, f.input, context)).state,
    ).toBe('queued');
  });
  it('blocks uncertain submissions until an explicit audited resolution', async () => {
    const f = await fixture(),
      check = await service.start(f.card.customerId, f.input, context);
    vi.spyOn(provider, 'submit').mockRejectedValue(
      new KycError('kyc_submission_uncertain'),
    );
    await service.processNext();
    await expect(
      service.start(f.card.customerId, f.input, context),
    ).rejects.toMatchObject({ code: 'kyc_check_active' });
    await service.resolve(f.card.customerId, check.checkId, context);
    expect(
      (await service.start(f.card.customerId, f.input, context)).checkId,
    ).not.toBe(check.checkId);
    expect(
      await source.manager.countBy(AuditEventEntity, {
        action: 'customer.kyc_submission_resolved',
      }),
    ).toBe(1);
  });
  it('scopes attempts and response disclosure to their customer and keeps stale evidence', async () => {
    const first = await fixture(),
      other = await fixture(),
      check = await service.start(first.card.customerId, first.input, context);
    await expect(
      service.reveal(other.card.customerId, check.checkId, context),
    ).rejects.toMatchObject({ code: 'kyc_check_not_found' });
    const current = (await customers.get(first.card.customerId)).persons[0]!;
    await customers.updateIdentity(
      first.card.customerId,
      current.customerPersonId,
      {
        version: current.version,
        documentTypeId: 1,
        birthDate: '1990-01-02',
        citizenship: 'Россия',
        address: 'Тестовый адрес',
        series: '4500',
        number: '654321',
        issuedAt: '2010-01-02',
        issuedBy: 'Тестовый орган',
        issuingCountry: 'Россия',
      },
      context,
    );
    expect(
      (await service.list(first.card.customerId, current.customerPersonId))
        .items[0]?.stale,
    ).toBe(true);
    const submit = vi.spyOn(provider, 'submit');
    await service.processNext();
    expect(submit).not.toHaveBeenCalled();
    expect(
      (await service.list(first.card.customerId, current.customerPersonId))
        .items[0],
    ).toMatchObject({ state: 'failed', errorCode: 'kyc_version_conflict' });
  });
  it('pages all historical attempts and responses without losing same-millisecond rows', async () => {
    const f = await fixture(),
      check = await service.start(f.card.customerId, f.input, context);
    const template = await source.manager.findOneByOrFail(
      CustomerKycCheckEntity,
      { customerKycCheckId: check.checkId },
    );
    await source.manager.update(
      CustomerKycCheckEntity,
      { customerKycCheckId: check.checkId },
      { state: 'failed', completedAt: new Date() },
    );
    const createdAt = new Date('2026-01-01T00:00:00.000Z');
    for (let i = 0; i < 24; i++) {
      await source.manager.save(
        Object.assign(new CustomerKycCheckEntity(), template, {
          customerKycCheckId: randomUUID(),
          state: 'failed',
          completedAt: new Date(),
          createdAt,
        }),
      );
      await source.manager.save(
        source.manager.create(CustomerKycExchangeEntity, {
          customerKycCheckId: check.checkId,
          operation: 'result',
          responseStatus: 425,
          encryptedResponse: 'test-ciphertext',
          receivedAt: createdAt,
          createdAt,
        }),
      );
    }
    const attempts = await service.list(
      f.card.customerId,
      f.person.customerPersonId,
    );
    const older = await service.list(
      f.card.customerId,
      f.person.customerPersonId,
      attempts.nextCursor!,
    );
    expect(attempts.items).toHaveLength(20);
    expect(older.items).toHaveLength(5);
    expect(
      new Set([...attempts.items, ...older.items].map((item) => item.checkId))
        .size,
    ).toBe(25);
    expect(older.nextCursor).toBeNull();
    const first = await service.exchanges(f.card.customerId, check.checkId);
    const second = await service.exchanges(
      f.card.customerId,
      check.checkId,
      first.nextCursor!,
    );
    expect(first.items).toHaveLength(20);
    expect(second.items).toHaveLength(4);
    expect(
      new Set([...first.items, ...second.items].map((item) => item.exchangeId))
        .size,
    ).toBe(24);
    expect(second.nextCursor).toBeNull();
  });
  it('enforces append-only runtime response permissions and soft deletion', async () => {
    const f = await fixture(),
      check = await service.start(f.card.customerId, f.input, context);
    const row = await source.manager.save(
      source.manager.create(CustomerKycExchangeEntity, {
        customerKycCheckId: check.checkId,
        operation: 'result',
        responseStatus: 425,
        encryptedResponse: 'test-ciphertext',
        receivedAt: new Date(),
      }),
    );
    await expect(
      runtime.manager.update(
        CustomerKycExchangeEntity,
        { customerKycExchangeId: row.customerKycExchangeId },
        { encryptedResponse: 'rewritten' },
      ),
    ).rejects.toThrow('permission denied');
    await runtime.manager.softDelete(CustomerKycExchangeEntity, {
      customerKycExchangeId: row.customerKycExchangeId,
    });
    expect(
      (await service.exchanges(f.card.customerId, check.checkId)).items,
    ).toEqual([]);
    expect(
      await source.manager.count(CustomerKycExchangeEntity, {
        withDeleted: true,
      }),
    ).toBe(1);
  });
});
