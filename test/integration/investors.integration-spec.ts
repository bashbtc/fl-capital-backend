import { createHash, randomBytes, randomUUID } from 'node:crypto';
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
import { CustomerPersonEntity } from '../../src/customers/entity/customer-person.entity.js';
import { UserEntity } from '../../src/users/entity/user.entity.js';
import { CustomerEntity } from '../../src/customers/entity/customer.entity.js';
import { DocumentFileEntity } from '../../src/documents/entity/document-file.entity.js';
import { DocumentRepository } from '../../src/documents/repository/document.repository.js';
import { AuditWriter } from '../../src/audit/service/audit-writer.service.js';
import { AuditEventRegistry } from '../../src/audit/audit-event.registry.js';
import { AuditRepository } from '../../src/audit/repository/audit.repository.js';
import { AuditContextFactory } from '../../src/audit/service/audit-context.factory.js';
import { AuditEventEntity } from '../../src/audit/entity/audit-event.entity.js';
import type { UserAuditContext } from '../../src/audit/audit.types.js';
import { CUSTOMER_AUDIT_DEFINITIONS } from '../../src/customers/audit/customer-audit.definitions.js';
import { INVESTOR_AUDIT_DEFINITIONS } from '../../src/investors/investor-audit.definitions.js';
import { InvestorsService } from '../../src/investors/service/investors.service.js';
import { InvestorRepository } from '../../src/investors/repository/investor.repository.js';
import { CustomerInvestorTestEntity } from '../../src/investors/entity/customer-investor-test.entity.js';
import { CustomerInvestorDocumentEntity } from '../../src/investors/entity/customer-investor-document.entity.js';
import { CustomerInvestorAttachmentEntity } from '../../src/investors/entity/customer-investor-attachment.entity.js';
import {
  INVESTOR_DOCUMENT_KINDS,
  type InvestorSnapshot,
} from '../../src/investors/investors.types.js';

describe('investor workflow against PostgreSQL with restricted runtime permissions', () => {
  let database: StartedTestDatabase,
    source: DataSource,
    runtime: DataSource,
    customers: CustomersService,
    service: InvestorsService,
    writer: AuditWriter,
    context: UserAuditContext;
  const privacy = new CustomerPrivacyService({
    encryptionKeys: ['synthetic-investor-integration-key'],
  });
  beforeAll(async () => {
    database = await startPostgresTestContainer();
    source = createTestDataSource(database.getConnectionUri());
    await source.initialize();
    await source.runMigrations();
    const password = randomBytes(32).toString('hex');
    await source.query(
      `CREATE ROLE investor_test_runtime LOGIN PASSWORD '${password}' IN ROLE flcapital_runtime`,
    );
    const url = new URL(database.getConnectionUri());
    url.username = 'investor_test_runtime';
    url.password = password;
    runtime = createTestDataSource(url.toString());
    await runtime.initialize();
    writer = new AuditWriter(
      new AuditEventRegistry([
        ...CUSTOMER_AUDIT_DEFINITIONS,
        ...INVESTOR_AUDIT_DEFINITIONS,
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
    service = new InvestorsService(
      runtime,
      new InvestorRepository(runtime),
      repository,
      new DocumentRepository(runtime),
      privacy,
      writer,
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
  afterEach(() => vi.restoreAllMocks());
  afterAll(async () => {
    await runtime?.destroy();
    await source?.destroy();
    await database?.stop();
  });
  async function fixture(
    customerType:
      'individual' | 'self_employed' | 'entrepreneur' = 'individual',
  ) {
    const card = await customers.create(
        plainToInstance(CreateCustomerDto, {
          customerType,
          ...(customerType === 'entrepreneur'
            ? {
                ogrnip: '123456789012345',
                registeredAddress: 'Синтетический адрес ИП',
              }
            : {}),
          firstName: 'Иван',
          middleName: 'Иванович',
          lastName: 'Тестовый',
          email: randomUUID() + '@example.com',
          phone: '+79001234567',
          telegram: '@investor_test',
          inn: '123456789012',
        }),
        context,
      ),
      person = card.persons[0]!;
    await customers.updateIdentity(
      card.customerId,
      person.customerPersonId,
      {
        version: person.version,
        documentTypeId: 1,
        birthDate: '1990-01-02',
        citizenship: 'Россия',
        address: 'Синтетический адрес',
        series: '4500',
        number: '123456',
        issuedAt: '2010-01-02',
        issuedBy: 'Тестовый орган',
        issuingCountry: 'Россия',
      },
      context,
    );
    const attempt = await service.create(
      card.customerId,
      { requestId: randomUUID() },
      context,
    );
    return { card, person, attempt };
  }
  async function file(
    f: Awaited<ReturnType<typeof fixture>>,
    state: 'available' | 'pending_storage' = 'available',
  ) {
    return source.manager.save(
      DocumentFileEntity,
      source.manager.create(DocumentFileEntity, {
        customerId: f.card.customerId,
        customerPersonId: f.person.customerPersonId,
        kind: 'other',
        originalName: 'signed-synthetic-test.png',
        mimeType: 'image/png',
        sizeBytes: 100,
        sha256: 'a'.repeat(64),
        storageKey: randomUUID(),
        state,
        createdBy: context.userId,
      }),
    );
  }
  async function withScan() {
    const f = await fixture(),
      scan = await file(f),
      attempt = await service.attach(
        f.card.customerId,
        f.attempt.attemptId,
        {
          attemptVersion: f.attempt.version,
          fileId: scan.documentFileId,
          role: 'package',
        },
        context,
      );
    return { ...f, attempt, scan };
  }
  function decision(
    f: Awaited<ReturnType<typeof fixture>>,
    isQualified = true,
  ) {
    return {
      attemptVersion: f.attempt.version,
      investorVersion: 1,
      isQualified,
      ...(isQualified ? { qualifiedOn: '2026-01-01' } : {}),
      requestId: randomUUID(),
    };
  }
  it('returns a persisted default, a calendar-zero placeholder and no fabricated assignment', async () => {
    const f = await fixture();
    expect(await service.summary(f.card.customerId)).toMatchObject({
      applicable: true,
      isQualified: false,
      qualifiedOn: null,
      assignedBy: null,
      assignedAt: null,
      investorVersion: 1,
      turnover: { amount: '0', calculated: false, currency: 'RUB' },
    });
  });
  it('keeps the actual eight questions encrypted and makes creation retries idempotent', async () => {
    const f = await fixture(),
      requestId = randomUUID(),
      a = await service.create(f.card.customerId, { requestId }, context),
      b = await service.create(f.card.customerId, { requestId }, context);
    expect(a.attemptId).toBe(b.attemptId);
    const row = await source.manager.findOneByOrFail(
        CustomerInvestorTestEntity,
        { customerInvestorTestId: a.attemptId },
      ),
      snapshot = privacy.decrypt<InvestorSnapshot>(
        row.encryptedSnapshot,
        `investor-test:${f.card.customerId}:${a.attemptId}`,
      );
    expect(snapshot.questions.map((q) => q.block)).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8,
    ]);
    expect(JSON.stringify(a)).not.toContain('4500');
    expect(row.encryptedSnapshot).not.toContain('Тестовый');
    expect(
      await source.manager.countBy(CustomerInvestorTestEntity, {
        customerId: f.card.customerId,
      }),
    ).toBe(2);
  });
  it('reserves unique sequential numbers under concurrent creation and allows unlimited same-day attempts', async () => {
    const f = await fixture(),
      attempts = await Promise.all(
        Array.from({ length: 4 }, () =>
          service.create(
            f.card.customerId,
            { requestId: randomUUID() },
            context,
          ),
        ),
      );
    expect(attempts.map((a) => a.attemptNumber).sort((a, b) => a - b)).toEqual([
      2, 3, 4, 5,
    ]);
    const page = await service.list(f.card.customerId, { limit: 2 });
    expect(page.items).toHaveLength(2);
    expect(page.nextCursor).toBeTruthy();
    const next = await service.list(f.card.customerId, {
      limit: 2,
      cursor: page.nextCursor!,
    });
    expect(
      next.items.every(
        (a) => !page.items.some((b) => b.attemptId === a.attemptId),
      ),
    ).toBe(true);
    await expect(
      service.list(f.card.customerId, { limit: 2, cursor: 'bad' }),
    ).rejects.toMatchObject({ code: 'investor_cursor_invalid' });
  });
  it('saves all seven artifacts once and reprints their immutable snapshot after card changes', async () => {
    const f = await fixture();
    for (const kind of INVESTOR_DOCUMENT_KINDS) {
      const a = await service.generate(
          f.card.customerId,
          f.attempt.attemptId,
          { kind },
          context,
        ),
        b = await service.generate(
          f.card.customerId,
          f.attempt.attemptId,
          { kind },
          context,
        );
      expect(a.documentId).toBe(b.documentId);
      const html = await service.preview(
        f.card.customerId,
        a.documentId,
        context,
      );
      if (kind !== 'annual_notice')
        expect(html).toContain('Тестовый Иван Иванович');
      if (kind === 'questionnaire') expect(html).toContain('123456789012');
      else expect(html).not.toContain('class="summary"');
      expect(html).not.toContain('INV-');
    }
    const doc = (await service.detail(f.card.customerId, f.attempt.attemptId))
        .documents[0]!,
      before = await service.preview(
        f.card.customerId,
        doc.documentId,
        context,
      );
    await source.manager.update(
      CustomerEntity,
      { customerId: f.card.customerId },
      { phone: '+79001234568', version: 2 },
    );
    await source.manager.update(
      CustomerPersonEntity,
      { customerPersonId: f.person.customerPersonId },
      { lastName: 'Изменённый', version: 3 },
    );
    await source.manager.update(
      UserEntity,
      { userId: context.userId },
      { lastName: 'Новыйсотрудник' },
    );
    await customers.updateIdentity(
      f.card.customerId,
      f.person.customerPersonId,
      {
        version: 3,
        documentTypeId: 1,
        birthDate: '1990-01-02',
        citizenship: 'Россия',
        address: 'Новый синтетический адрес',
        series: '4500',
        number: '654321',
        issuedAt: '2010-01-02',
        issuedBy: 'Новый тестовый орган',
        issuingCountry: 'Россия',
      },
      context,
    );
    expect(
      await service.preview(f.card.customerId, doc.documentId, context),
    ).toBe(before);
    expect(
      (await service.detail(f.card.customerId, f.attempt.attemptId))
        .customerDataChanged,
    ).toBe(true);
    expect(await source.manager.count(CustomerInvestorDocumentEntity)).toBe(7);
    const next = await service.create(
      f.card.customerId,
      { requestId: randomUUID() },
      context,
    );
    const fresh = await service.generate(
      f.card.customerId,
      next.attemptId,
      { kind: 'questionnaire' },
      context,
    );
    const freshHtml = await service.preview(
      f.card.customerId,
      fresh.documentId,
      context,
    );
    expect(freshHtml).toContain('Изменённый');
    expect(freshHtml).toContain('654321');
    expect(freshHtml).toContain('+79001234568');
    expect(freshHtml).not.toContain('Новыйсотрудник');
    const freshApplication = await service.generate(
      f.card.customerId,
      next.attemptId,
      { kind: 'testing_application' },
      context,
    );
    expect(
      await service.preview(
        f.card.customerId,
        freshApplication.documentId,
        context,
      ),
    ).toContain('Новыйсотрудник');
  });
  it('preserves legacy printed HTML and generates the reduced layout only for new artifacts', async () => {
    const f = await fixture();
    const documentId = randomUUID();
    const legacyHtml =
      '<section class="summary">Legacy INV-7-1-questionnaire</section>';
    await source.manager.save(
      CustomerInvestorDocumentEntity,
      source.manager.create(CustomerInvestorDocumentEntity, {
        customerInvestorDocumentId: documentId,
        customerId: f.card.customerId,
        customerPersonId: f.person.customerPersonId,
        customerInvestorTestId: f.attempt.attemptId,
        kind: 'questionnaire',
        documentNumber: 'INV-7-1-questionnaire',
        templateVersion: 'fortlite-investor-2026-12-03-v1',
        templateHash: 'a'.repeat(64),
        payloadVersion: 1,
        encryptedPayload: privacy.encrypt(
          { version: 1, html: legacyHtml },
          `investor-document:${f.card.customerId}:${documentId}`,
        ),
        contentSha256: createHash('sha256').update(legacyHtml).digest('hex'),
        createdBy: context.userId,
      }),
    );
    const existing = await service.generate(
      f.card.customerId,
      f.attempt.attemptId,
      { kind: 'questionnaire' },
      context,
    );
    expect(existing.documentId).toBe(documentId);
    expect(existing.templateVersion).toBe('fortlite-investor-2026-12-03-v1');
    expect(await service.preview(f.card.customerId, documentId, context)).toBe(
      legacyHtml,
    );
    const next = await service.create(
      f.card.customerId,
      { requestId: randomUUID() },
      context,
    );
    const fresh = await service.generate(
      f.card.customerId,
      next.attemptId,
      { kind: 'questionnaire' },
      context,
    );
    expect(fresh.templateVersion).toBe('fortlite-investor-2026-12-03-v2');
    expect(
      await service.preview(f.card.customerId, fresh.documentId, context),
    ).not.toContain('INV-');
    expect(await service.preview(f.card.customerId, documentId, context)).toBe(
      legacyHtml,
    );
  });
  it('supports individual, self-employed and entrepreneur customers', async () => {
    for (const type of [
      'individual',
      'self_employed',
      'entrepreneur',
    ] as const) {
      const f = await fixture(type);
      expect(await service.summary(f.card.customerId)).toMatchObject({
        applicable: true,
        isQualified: false,
      });
      expect(f.attempt.attemptNumber).toBe(1);
    }
  });
  it('keeps qualification and concurrent contact edits without invalidating the core revision', async () => {
    const f = await withScan();
    const before = await customers.get(f.card.customerId);
    await Promise.all([
      customers.update(
        f.card.customerId,
        { version: before.version, phone: '+79001234568' },
        context,
      ),
      service.complete(
        f.card.customerId,
        f.attempt.attemptId,
        decision(f),
        context,
      ),
    ]);
    expect(await customers.get(f.card.customerId)).toMatchObject({
      phone: '+79001234568',
      version: before.version + 1,
    });
    expect(await service.summary(f.card.customerId)).toMatchObject({
      isQualified: true,
      investorVersion: 2,
    });
  });
  it('rejects foreign attempt and printed-document identifiers in reads and attachments', async () => {
    const f = await fixture(),
      g = await fixture();
    const doc = await service.generate(
      f.card.customerId,
      f.attempt.attemptId,
      { kind: 'questionnaire' },
      context,
    );
    await expect(
      service.detail(g.card.customerId, f.attempt.attemptId),
    ).rejects.toMatchObject({ code: 'investor_test_not_found' });
    await expect(
      service.preview(g.card.customerId, doc.documentId, context),
    ).rejects.toMatchObject({ code: 'investor_document_not_found' });
    const scan = await file(g);
    await expect(
      service.attach(
        g.card.customerId,
        g.attempt.attemptId,
        {
          attemptVersion: g.attempt.version,
          fileId: scan.documentFileId,
          role: 'questionnaire',
          documentId: doc.documentId,
        },
        context,
      ),
    ).rejects.toMatchObject({ code: 'investor_document_not_found' });
  });
  it('excludes soft-deleted printed forms, attempts, personas and customer cards', async () => {
    const f = await fixture();
    const doc = await service.generate(
      f.card.customerId,
      f.attempt.attemptId,
      { kind: 'questionnaire' },
      context,
    );
    await source.manager.softDelete(CustomerInvestorDocumentEntity, {
      customerInvestorDocumentId: doc.documentId,
    });
    await expect(
      service.preview(f.card.customerId, doc.documentId, context),
    ).rejects.toMatchObject({ code: 'investor_document_not_found' });
    await source.manager.softDelete(CustomerInvestorTestEntity, {
      customerInvestorTestId: f.attempt.attemptId,
    });
    await expect(
      service.detail(f.card.customerId, f.attempt.attemptId),
    ).rejects.toMatchObject({ code: 'investor_test_not_found' });
    const g = await fixture();
    await source.transaction(async (manager) => {
      await manager.softDelete(CustomerEntity, {
        customerId: g.card.customerId,
      });
      await manager.softDelete(CustomerPersonEntity, {
        customerPersonId: g.person.customerPersonId,
      });
    });
    await expect(service.summary(g.card.customerId)).rejects.toMatchObject({
      code: 'customer_not_found',
    });
  });
  it('does not issue private HTML if access audit fails', async () => {
    const f = await fixture(),
      doc = await service.generate(
        f.card.customerId,
        f.attempt.attemptId,
        { kind: 'questionnaire' },
        context,
      );
    vi.spyOn(writer, 'append').mockRejectedValueOnce(
      new Error('audit unavailable'),
    );
    await expect(
      service.preview(f.card.customerId, doc.documentId, context),
    ).rejects.toThrow('audit unavailable');
  });
  it('requires an available scan and rejects a pending scan or another customer’s original', async () => {
    const f = await fixture();
    await expect(
      service.complete(
        f.card.customerId,
        f.attempt.attemptId,
        decision(f),
        context,
      ),
    ).rejects.toMatchObject({ code: 'investor_scan_required' });
    const pending = await file(f, 'pending_storage');
    await expect(
      service.attach(
        f.card.customerId,
        f.attempt.attemptId,
        { attemptVersion: 1, fileId: pending.documentFileId, role: 'package' },
        context,
      ),
    ).rejects.toMatchObject({ code: 'investor_attachment_invalid' });
    const other = await fixture(),
      foreign = await file(other);
    await expect(
      service.attach(
        f.card.customerId,
        f.attempt.attemptId,
        { attemptVersion: 1, fileId: foreign.documentFileId, role: 'package' },
        context,
      ),
    ).rejects.toMatchObject({ code: 'document_not_found' });
  });
  it('soft-unlinks a mistaken draft scan and preserves the original', async () => {
    const f = await withScan(),
      link = f.attempt.attachments[0]!;
    const retry = await service.attach(
      f.card.customerId,
      f.attempt.attemptId,
      { attemptVersion: 1, fileId: f.scan.documentFileId, role: 'package' },
      context,
    );
    expect(retry.attachments).toHaveLength(1);
    const result = await service.unlink(
      f.card.customerId,
      f.attempt.attemptId,
      link.attachmentId,
      f.attempt.version,
      context,
    );
    expect(result.attachments).toEqual([]);
    expect(
      await source.manager.count(CustomerInvestorAttachmentEntity, {
        withDeleted: true,
      }),
    ).toBe(1);
    expect(await source.manager.count(DocumentFileEntity)).toBe(1);
  });
  it('saves trusted author/time, preserves KYC version and retries completion without a duplicate decision', async () => {
    const f = await withScan(),
      before = await source.manager.findOneByOrFail(CustomerEntity, {
        customerId: f.card.customerId,
      }),
      input = decision(f);
    const a = await service.complete(
        f.card.customerId,
        f.attempt.attemptId,
        input,
        context,
      ),
      b = await service.complete(
        f.card.customerId,
        f.attempt.attemptId,
        input,
        context,
      );
    expect(a).toEqual(b);
    const summary = await service.summary(f.card.customerId),
      after = await source.manager.findOneByOrFail(CustomerEntity, {
        customerId: f.card.customerId,
      });
    expect(summary).toMatchObject({
      isQualified: true,
      qualifiedOn: '2026-01-01',
      assignedBy: { userId: context.userId },
      investorVersion: 2,
    });
    expect(summary.assignedAt).toBeTruthy();
    expect(after.version).toBe(before.version);
    expect(
      await source.manager.countBy(AuditEventEntity, {
        action: 'customer.investor_status_changed',
      }),
    ).toBe(1);
    await expect(
      service.complete(
        f.card.customerId,
        f.attempt.attemptId,
        { ...input, isQualified: false, qualifiedOn: undefined },
        context,
      ),
    ).rejects.toMatchObject({ code: 'investor_request_conflict' });
  });
  it('records false as a real decision and does not change status when starting or cancelling later attempts', async () => {
    const f = await withScan();
    await service.complete(
      f.card.customerId,
      f.attempt.attemptId,
      decision(f, false),
      context,
    );
    expect(await service.summary(f.card.customerId)).toMatchObject({
      isQualified: false,
      assignedBy: { userId: context.userId },
      qualifiedOn: null,
    });
    const next = await service.create(
      f.card.customerId,
      { requestId: randomUUID() },
      context,
    );
    await service.cancel(
      f.card.customerId,
      next.attemptId,
      next.version,
      context,
    );
    expect((await service.summary(f.card.customerId)).investorVersion).toBe(2);
    await expect(
      service.generate(
        f.card.customerId,
        next.attemptId,
        { kind: 'questionnaire' },
        context,
      ),
    ).rejects.toMatchObject({ code: 'investor_state_conflict' });
  });
  it('rolls back both the current status and completed attempt when audit fails', async () => {
    const f = await withScan();
    vi.spyOn(writer, 'append').mockRejectedValueOnce(
      new Error('audit rejected'),
    );
    await expect(
      service.complete(
        f.card.customerId,
        f.attempt.attemptId,
        decision(f),
        context,
      ),
    ).rejects.toThrow('audit rejected');
    expect(await service.summary(f.card.customerId)).toMatchObject({
      isQualified: false,
      investorVersion: 1,
      assignedBy: null,
    });
    expect(
      (await service.detail(f.card.customerId, f.attempt.attemptId)).state,
    ).toBe('draft');
  });
  it('serializes concurrent decisions without losing the winning state', async () => {
    const f = await withScan(),
      results = await Promise.allSettled([
        service.complete(
          f.card.customerId,
          f.attempt.attemptId,
          decision(f),
          context,
        ),
        service.complete(
          f.card.customerId,
          f.attempt.attemptId,
          decision(f, false),
          context,
        ),
      ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((r) => r.status === 'rejected')).toHaveLength(1);
    const current = await service.summary(f.card.customerId);
    const persisted = await service.detail(
      f.card.customerId,
      f.attempt.attemptId,
    );
    expect(current.investorVersion).toBe(2);
    expect(current.isQualified).toBe(persisted.decisionIsQualified);
  });
  it('corrects current status without overwriting the historical attempt and rejects stale status versions', async () => {
    const f = await withScan();
    await service.complete(
      f.card.customerId,
      f.attempt.attemptId,
      decision(f),
      context,
    );
    await service.change(
      f.card.customerId,
      {
        investorVersion: 2,
        isQualified: false,
        sourceAttemptId: f.attempt.attemptId,
      },
      context,
    );
    expect(await service.summary(f.card.customerId)).toMatchObject({
      isQualified: false,
      qualifiedOn: null,
      investorVersion: 3,
    });
    expect(
      (await service.detail(f.card.customerId, f.attempt.attemptId))
        .decisionIsQualified,
    ).toBe(true);
    await expect(
      service.change(
        f.card.customerId,
        {
          investorVersion: 2,
          isQualified: false,
          sourceAttemptId: f.attempt.attemptId,
        },
        context,
      ),
    ).rejects.toMatchObject({ code: 'investor_version_conflict' });
    expect(
      await source.manager.countBy(AuditEventEntity, {
        action: 'customer.investor_status_changed',
      }),
    ).toBe(2);
  });
  it('prevents mutation of completed evidence, physical deletion and soft-deleted scan reuse', async () => {
    const f = await withScan();
    await source.manager.softDelete(DocumentFileEntity, {
      documentFileId: f.scan.documentFileId,
    });
    await expect(
      service.complete(
        f.card.customerId,
        f.attempt.attemptId,
        decision(f),
        context,
      ),
    ).rejects.toMatchObject({ code: 'investor_scan_required' });
    const g = await withScan();
    await service.complete(
      g.card.customerId,
      g.attempt.attemptId,
      decision(g),
      context,
    );
    await expect(
      source.manager.update(
        CustomerInvestorTestEntity,
        { customerInvestorTestId: g.attempt.attemptId },
        { decisionIsQualified: false, qualifiedOn: null },
      ),
    ).rejects.toThrow('immutable');
    for (const table of [
      'customer_investor_test',
      'customer_investor_document',
      'customer_investor_attachment',
    ])
      expect(
        await source.query(
          "SELECT has_table_privilege('flcapital_runtime',$1,'DELETE') allowed",
          ['crm.' + table],
        ),
      ).toEqual([{ allowed: false }]);
  });
  it('enforces non-applicability for organizations in both application and database', async () => {
    const company = await customers.create(
      plainToInstance(CreateCustomerDto, {
        customerType: 'company',
        companyName: 'ООО Тест',
        email: randomUUID() + '@example.com',
        phone: '+79001234567',
        telegram: '@investor_company',
        inn: '1234567890',
        kpp: '123456789',
        ogrn: '1234567890123',
        legalAddress: 'Тестовый адрес',
        registrationPlace: 'Уфа',
      }),
      context,
    );
    expect(await service.summary(company.customerId)).toMatchObject({
      applicable: false,
      isQualified: null,
    });
    await expect(
      service.create(company.customerId, { requestId: randomUUID() }, context),
    ).rejects.toMatchObject({ code: 'investor_not_applicable' });
    await expect(
      source.manager.update(
        CustomerEntity,
        { customerId: company.customerId },
        { investorIsQualified: false },
      ),
    ).rejects.toThrow('customer_investor_applicability_check');
  });
});
