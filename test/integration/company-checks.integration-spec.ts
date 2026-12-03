import { randomBytes, randomUUID } from 'node:crypto';
import { plainToInstance } from 'class-transformer';
import type { DataSource } from 'typeorm';
import { AuditEventRegistry } from '../../src/audit/audit-event.registry.js';
import type { UserAuditContext } from '../../src/audit/audit.types.js';
import { AuditEventEntity } from '../../src/audit/entity/audit-event.entity.js';
import { AuditRepository } from '../../src/audit/repository/audit.repository.js';
import { AuditContextFactory } from '../../src/audit/service/audit-context.factory.js';
import { AuditWriter } from '../../src/audit/service/audit-writer.service.js';
import { COMPANY_CHECK_AUDIT } from '../../src/company-checks/company-checks.audit.js';
import { parseCompanyChecksConfig } from '../../src/company-checks/company-checks.config.js';
import {
  FOCUS_METHODS,
  type FocusExchange,
  type FocusMethod,
} from '../../src/company-checks/company-checks.types.js';
import { CompanyCheckPageQueryDto } from '../../src/company-checks/dto/company-check.dto.js';
import { FocusClient } from '../../src/company-checks/provider/focus.client.js';
import { CompanyCheckRepository } from '../../src/company-checks/repository/company-check.repository.js';
import { CompanyCheckService } from '../../src/company-checks/service/company-check.service.js';
import { CompanyCheckWorkerService } from '../../src/company-checks/service/company-check-worker.service.js';
import { CUSTOMER_AUDIT_DEFINITIONS } from '../../src/customers/audit/customer-audit.definitions.js';
import { CreateCustomerDto } from '../../src/customers/dto/customer-input.dto.js';
import { CustomerRepository } from '../../src/customers/repository/customer.repository.js';
import { CustomerHistoryService } from '../../src/customers/service/customer-history.service.js';
import { CustomerPrivacyService } from '../../src/customers/service/customer-privacy.service.js';
import { CustomersService } from '../../src/customers/service/customers.service.js';
import {
  startPostgresTestContainer,
  type StartedTestDatabase,
} from '../database/postgres-test-container.js';
import { resetAuthDatabase } from '../database/reset-auth-database.js';
import { createTestDataSource } from '../database/test-data-source.js';
import { createTestUser } from '../fixtures/user.fixture.js';

describe('Контур.Фокус через PostgreSQL runtime-role', () => {
  const config = parseCompanyChecksConfig({
    FOCUS_ENABLED: true,
    FOCUS_API_KEY: 'synthetic-focus-credential',
  });
  const actors = new AuditContextFactory();
  const pii = new CustomerPrivacyService({
    encryptionKeys: ['synthetic-focus-app-encryption-key'],
  });
  const limit = new CompanyCheckPageQueryDto();
  const inn = '1234567890',
    ogrn = '0123456789012';
  let postgres: StartedTestDatabase,
    source: DataSource,
    runtime: DataSource,
    customers: CustomersService,
    checks: CompanyCheckService,
    repository: CompanyCheckRepository,
    customerRepository: CustomerRepository,
    worker: CompanyCheckWorkerService,
    client: FocusClient,
    writer: AuditWriter,
    actor: UserAuditContext;
  const makeWorker = (options = config) =>
    new CompanyCheckWorkerService(
      runtime,
      repository,
      client,
      pii,
      writer,
      actors,
      options,
    );

  function response(method: FocusMethod): FocusExchange {
    const extensions = {
      req: {
        UL: {
          legalName: { full: 'ООО Реестр' },
          heads: [{ fio: 'Синтетический Руководитель' }],
        },
      },
      egrDetails: { UL: { regInfo: { ogrnDate: '2020-01-01' } } },
      legalAnalytics: {
        legalAnalyticsData: {
          unreliableAddress: { data: false, isActual: true },
        },
      },
      bankruptcyAnalytics: {
        bankruptcyAnalyticsData: { currentStage: { isActual: false } },
      },
    };
    const json = [{ inn, ogrn, ...extensions[method] }];
    return {
      status: 200,
      contentType: 'application/json',
      failure: null,
      retryAfterMs: null,
      truncated: false,
      body: JSON.stringify(json),
      json,
      receivedAt: new Date(),
    };
  }

  function createCompany() {
    return customers.create(
      plainToInstance(CreateCustomerDto, {
        customerType: 'company',
        companyName: 'ООО Карточка',
        shortName: 'Карточка',
        inn,
        kpp: '012345678',
        ogrn,
        legalAddress: 'Москва',
        registrationPlace: 'Москва',
        email: randomUUID() + '@example.com',
        phone: '+79001234567',
        telegram: '@focus_test',
      }),
      actor,
    );
  }

  async function makeReady() {
    await source.query(
      'UPDATE crm.company_check_provider_state SET next_request_at=NULL, cooldown_until=NULL',
    );
    await source.query(
      "UPDATE crm.customer_company_check_request SET next_attempt_at=now() WHERE state='queued'",
    );
  }

  beforeAll(async () => {
    postgres = await startPostgresTestContainer();
    source = createTestDataSource(postgres.getConnectionUri());
    await source.initialize();
    await source.runMigrations();
    const password = randomBytes(32).toString('hex');
    await source.query(
      `CREATE ROLE focus_test_runtime LOGIN PASSWORD '${password}' IN ROLE flcapital_runtime`,
    );
    const url = new URL(postgres.getConnectionUri());
    url.username = 'focus_test_runtime';
    url.password = password;
    runtime = createTestDataSource(url.toString());
    await runtime.initialize();
    writer = new AuditWriter(
      new AuditEventRegistry([
        ...CUSTOMER_AUDIT_DEFINITIONS,
        ...COMPANY_CHECK_AUDIT,
      ]),
      new AuditRepository(),
    );
    customerRepository = new CustomerRepository(runtime);
    customers = new CustomersService(
      runtime,
      customerRepository,
      new CustomerHistoryService(runtime, customerRepository, pii, writer),
      pii,
    );
    repository = new CompanyCheckRepository(runtime);
    checks = new CompanyCheckService(
      runtime,
      customerRepository,
      repository,
      pii,
      writer,
      config,
    );
    client = new FocusClient(config);
    worker = makeWorker();
  });
  beforeEach(async () => {
    await resetAuthDatabase(source);
    await source.query(
      'UPDATE crm.company_check_provider_state SET next_request_at=NULL, cooldown_until=NULL, request_day=NULL, reserved_request_count=0, lease_until=NULL, lease_token=NULL',
    );
    const user = await createTestUser(source, { roleCode: 'administrator' });
    actor = actors.fromUser(
      { userId: user.userId, sessionUuid: randomUUID() },
      randomUUID(),
    );
  });
  afterEach(() => vi.restoreAllMocks());
  afterAll(async () => {
    await runtime?.destroy();
    await source?.destroy();
    await postgres?.stop();
  });

  it('starts once, shares its lease, journals all methods, reveals audited ciphertext, and only references the report in a manual decision', async () => {
    const provider = vi
      .spyOn(client, 'request')
      .mockImplementation(async (method) => response(method as FocusMethod));
    const card = await createCompany();
    const input = { customerVersion: card.version, requestId: randomUUID() };
    const [start, duplicate] = await Promise.all([
      checks.start(card.customerId, input, actor),
      checks.start(card.customerId, input, actor),
    ]);
    expect(start).toEqual(duplicate);
    await expect(
      checks.start(
        card.customerId,
        { ...input, requestId: randomUUID() },
        actor,
      ),
    ).rejects.toMatchObject({ code: 'company_check_active' });
    await expect(
      checks.start(
        card.customerId,
        { ...input, customerVersion: card.version + 1 },
        actor,
      ),
    ).rejects.toMatchObject({ code: 'company_check_request_conflict' });
    await Promise.all([worker.processOnce(), makeWorker().processOnce()]);
    expect(provider.mock.calls).toEqual([['req', { ogrn }]]);
    await expect(
      checks.reveal(card.customerId, start.checkId, actor),
    ).rejects.toMatchObject({ code: 'company_check_report_pending' });
    for (const method of FOCUS_METHODS.slice(1)) {
      await makeReady();
      await worker.processOnce();
      expect(provider.mock.lastCall?.[0]).toBe(method);
    }
    const detail = await checks.detail(card.customerId, start.checkId);
    expect(detail).toMatchObject({
      state: 'completed',
      isCurrent: true,
      hasReport: true,
      failure: null,
    });
    expect(JSON.stringify(detail)).not.toMatch(/Руководитель|1234567890/u);
    const report = await checks.reveal(card.customerId, start.checkId, actor);
    expect(report.sections.map((s) => s.method)).toEqual(FOCUS_METHODS);
    expect(report.snapshot.companyName).toBe('ООО Карточка');
    const firstPage = await checks.requests(card.customerId, start.checkId, {
      limit: 2,
    });
    expect(firstPage.items).toHaveLength(2);
    const next = await checks.requests(card.customerId, start.checkId, {
      limit: limit.limit,
      cursor: firstPage.nextCursor!,
    });
    const request = next.items.find((row) => row.method === 'req')!;
    expect(
      await checks.response(
        card.customerId,
        start.checkId,
        request.requestId,
        actor,
      ),
    ).toMatchObject({
      body: expect.stringContaining('Синтетический Руководитель'),
    });
    expect(await customers.get(card.customerId)).toMatchObject({
      version: card.version,
      reviews: [],
    });
    const review = {
      version: card.version,
      kind: 'kyc' as const,
      state: 'passed' as const,
      evidence: 'Решение сотрудника',
      sourceCompanyCheckId: start.checkId,
    };
    const foreign = await createCompany();
    await expect(
      customers.review(foreign.customerId, review, actor),
    ).rejects.toMatchObject({ code: 'company_check_source_stale' });
    expect(
      await customers.review(card.customerId, review, actor),
    ).toMatchObject({ sourceCompanyCheckId: start.checkId });
    await customers.update(
      card.customerId,
      { version: card.version, companyName: 'ООО После проверки' },
      actor,
    );
    expect(await checks.detail(card.customerId, start.checkId)).toMatchObject({
      isCurrent: false,
    });
    await expect(
      customers.review(
        card.customerId,
        { ...review, version: card.version + 1 },
        actor,
      ),
    ).rejects.toMatchObject({ code: 'company_check_source_stale' });
    expect(
      await customers.review(
        card.customerId,
        {
          ...review,
          version: card.version + 1,
          sourceCompanyCheckId: undefined,
        },
        actor,
      ),
    ).toMatchObject({ sourceCompanyCheckId: null });
    const events = await source.manager.findBy(AuditEventEntity, {
      resourceType: 'customer',
      resourceId: String(card.customerId),
    });
    expect(
      events.filter(
        (event) => event.action === 'customer.company_check_started',
      ),
    ).toHaveLength(1);
    expect(
      events.filter(
        (event) => event.action === 'customer.company_check_response_viewed',
      ),
    ).toHaveLength(1);
    expect(
      events.filter(
        (event) => event.action === 'customer.company_check_report_viewed',
      ),
    ).toHaveLength(1);
    expect(JSON.stringify(events)).not.toContain('Синтетический Руководитель');
    await expect(
      runtime.query(
        'DELETE FROM crm.customer_company_check_request WHERE customer_company_check_request_id = $1',
        [request.requestId],
      ),
    ).rejects.toThrow(/permission denied/u);
    await expect(
      runtime.query(
        'UPDATE crm.customer_company_check_request SET response_status=204 WHERE customer_company_check_request_id=$1',
        [request.requestId],
      ),
    ).rejects.toThrow(/immutable/u);
  });

  it('stops after unmatched req, enforces a shared budget and reports partial outcomes without creating reviews', async () => {
    const provider = vi
      .spyOn(client, 'request')
      .mockImplementation(async (method) =>
        method === 'req'
          ? { ...response('req'), body: '[]', json: [] }
          : response(method as FocusMethod),
      );
    const card = await createCompany();
    const failed = await checks.start(
      card.customerId,
      { customerVersion: card.version, requestId: randomUUID() },
      actor,
    );
    await worker.processOnce();
    expect(await checks.detail(card.customerId, failed.checkId)).toMatchObject({
      state: 'failed',
      failure: 'subject_not_found',
      hasReport: false,
    });
    await makeReady();
    await makeWorker({ ...config, dailyBudget: 1 }).processOnce();
    expect(provider).toHaveBeenCalledTimes(1);
    const active = await checks.start(
      card.customerId,
      { customerVersion: card.version, requestId: randomUUID() },
      actor,
    );
    await makeWorker({ ...config, dailyBudget: 1 }).processOnce();
    expect(await checks.detail(card.customerId, active.checkId)).toMatchObject({
      state: 'queued',
    });
    provider.mockImplementation(async (method) =>
      method === 'legalAnalytics'
        ? {
            ...response(method),
            status: 403,
            failure: 'access_or_limit_denied',
            json: undefined,
          }
        : response(method as FocusMethod),
    );
    for (const _method of FOCUS_METHODS) {
      await makeReady();
      await worker.processOnce();
    }
    expect(await checks.detail(card.customerId, active.checkId)).toMatchObject({
      state: 'partial',
      failure: 'access_or_limit_denied',
      hasReport: true,
    });
    expect(
      (await checks.reveal(card.customerId, active.checkId, actor)).sections,
    ).toHaveLength(3);
    expect(await customers.get(card.customerId)).toMatchObject({
      version: card.version,
      reviews: [],
    });
  });

  it('rolls back the queue when launch auditing fails', async () => {
    const card = await createCompany();
    vi.spyOn(writer, 'append').mockRejectedValueOnce(
      new Error('forced audit failure'),
    );
    await expect(
      checks.start(
        card.customerId,
        { customerVersion: card.version, requestId: randomUUID() },
        actor,
      ),
    ).rejects.toThrow('forced audit failure');
    expect((await checks.list(card.customerId, limit)).items).toEqual([]);
    const disabled = new CompanyCheckService(
      runtime,
      customerRepository,
      repository,
      pii,
      writer,
      parseCompanyChecksConfig({}),
    );
    await expect(
      disabled.start(
        card.customerId,
        { customerVersion: card.version, requestId: randomUUID() },
        actor,
      ),
    ).rejects.toMatchObject({ code: 'company_check_disabled' });
  });
});
