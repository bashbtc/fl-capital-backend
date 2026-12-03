import { BadRequestException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { Request } from 'express';
import type { AuthPrincipal } from '../../auth/auth.types.js';
import { AuditContextFactory } from '../../audit/service/audit-context.factory.js';
import type { AuditWriter } from '../../audit/service/audit-writer.service.js';
import { CustomerEntity } from '../../customers/entity/customer.entity.js';
import { CustomerPrivacyService } from '../../customers/service/customer-privacy.service.js';
import { parseCompanyChecksConfig } from '../company-checks.config.js';
import {
  FOCUS_METHODS,
  type CompanySnapshot,
} from '../company-checks.types.js';
import { CompanyCheckController } from '../controller/company-check.controller.js';
import { CompanyCheckPageQueryDto } from '../dto/company-check.dto.js';
import { CustomerCompanyCheckRequestEntity as Call } from '../entity/customer-company-check-request.entity.js';
import { CustomerCompanyCheckEntity as Check } from '../entity/customer-company-check.entity.js';
import {
  checkHash,
  reportBinding,
  responseBinding,
  snapshotBinding,
} from './company-check-worker.service.js';
import { CompanyCheckService } from './company-check.service.js';

const snapshot: CompanySnapshot = {
  inn: '1234567890',
  ogrn: '0123456789012',
  kpp: null,
  companyName: 'Синтетическая карточка',
  shortName: null,
  legalAddress: null,
};
const now = new Date('2026-12-03T06:00:00Z');
const req = { id: randomUUID() } as Request;
const user: AuthPrincipal = {
  userId: 9,
  email: 'admin@example.com',
  role: { roleId: 1, code: 'administrator', name: 'Administrator' },
  sessionUuid: randomUUID(),
  authenticationMethods: ['pwd', 'mfa'],
  mfaEnrollmentRequired: false,
};

function fixture(enabled = true) {
  const audit = {
    append: vi.fn<AuditWriter['append']>().mockResolvedValue(undefined),
  };
  const context = new AuditContextFactory();
  const privacy = new CustomerPrivacyService({
    encryptionKeys: ['synthetic-focus-unit-customer-key'],
  });
  const config = parseCompanyChecksConfig({
    FOCUS_ENABLED: enabled,
    FOCUS_API_KEY: 'synthetic-unit-key',
  });
  const customer: CustomerEntity = Object.assign(
    new CustomerEntity(),
    snapshot,
    {
      customerId: 4,
      customerType: 'company' as const,
      version: 1,
    },
  );
  const command = {
    requestId: randomUUID(),
    customerVersion: customer.version,
  };
  const row: Check = Object.assign(new Check(), {
    customerId: 4,
    customerCompanyCheckId: 123,
    customerVersion: 1,
    createdBy: user.userId,
    createdAt: now,
    requestedMethods: [...FOCUS_METHODS],
    state: 'completed' as const,
    requestHash: checkHash(JSON.stringify([4, user.userId, 1])),
    snapshotHash: checkHash(JSON.stringify(snapshot)),
    reportSchemaVersion: 1,
  });
  const report = {
    req: {
      facts: [{ name: 'registryDirector', value: 'Синтетическое имя' }],
      comparisons: [],
      markers: [],
    },
  };
  row.encryptedSnapshot = privacy.encrypt(snapshot, snapshotBinding(row));
  row.encryptedReport = privacy.encrypt(report, reportBinding(row));
  const call: Call = Object.assign(new Call(), {
    customerCompanyCheckRequestId: 55,
    customerCompanyCheckId: 123,
    customerId: 4,
    retryOfRequestId: 54,
    requestNumber: 2,
    method: 'req' as const,
    state: 'succeeded' as const,
    responseStatus: 200,
    responseContentType: 'application/json' as const,
    receivedAt: now,
    outcomeRecordedAt: now,
    failureCode: null,
    truncated: false,
    acceptedForReport: true,
  });
  call.encryptedResponse = privacy.encrypt(
    { body: 'Синтетическое тело' },
    responseBinding(call),
  );
  const manager = {
    create: vi.fn((_entity: typeof Check, input: Partial<Check>) =>
      Object.assign(new Check(), input),
    ),
    insert: vi.fn().mockResolvedValue(undefined),
  };
  const source = {
    transaction: vi.fn(
      async (work: (mgr: typeof manager) => Promise<unknown>) => work(manager),
    ),
  };
  const customers = { requireCustomer: vi.fn().mockResolvedValue(customer) };
  const repository = {
    callsForChecks: vi.fn().mockResolvedValue([call]),
    authors: vi
      .fn()
      .mockResolvedValue(new Map([[user.userId, 'Тестовый сотрудник']])),
    checkHistory: vi.fn().mockResolvedValue([row]),
    nextAvailable: vi.fn().mockResolvedValue(now),
    requireCheck: vi.fn().mockResolvedValue(row),
    active: vi.fn().mockResolvedValue(null),
    byRequest: vi.fn().mockResolvedValue(null),
    nextCheckId: vi.fn().mockResolvedValue(123),
    create: vi.fn().mockResolvedValue(undefined),
    requestHistory: vi.fn().mockResolvedValue([call]),
    requestForDisclosure: vi.fn().mockResolvedValue(call),
  };
  const service = new CompanyCheckService(
    source as never,
    customers as never,
    repository as never,
    privacy,
    audit as never,
    config,
  );
  return {
    controller: new CompanyCheckController(service, context),
    service,
    manager,
    customers,
    repository,
    row,
    call,
    customer,
    command,
    audit,
    privacy,
  };
}

it('returns scoped metadata and uses the latest attempt of each method without exposing the snapshot', async () => {
  const f = fixture();
  f.repository.checkHistory.mockResolvedValue([
    f.row,
    Object.assign(new Check(), f.row, { customerCompanyCheckId: 122 }),
  ]);
  f.repository.callsForChecks.mockResolvedValue([
    Object.assign(new Call(), f.call, {
      requestNumber: 1,
      state: 'failed',
      failureCode: 'timeout',
    }),
    f.call,
  ]);
  const data = await f.controller.list(4, { limit: 1, cursor: 124 });
  expect(f.repository.checkHistory).toHaveBeenCalledWith(4, 124, 2);
  expect(data).toMatchObject({
    enabled: true,
    nextCursor: 123,
    nextProviderRequestAt: now.toISOString(),
    items: [
      {
        checkId: 123,
        isCurrent: true,
        hasReport: true,
        methods: [
          { method: 'req', state: 'succeeded', attempt: 2, failure: null },
        ],
      },
    ],
  });
  expect(JSON.stringify(data)).not.toMatch(
    /Синтетическое имя|Синтетическая карточка|encrypted/u,
  );
  f.customer.companyName = 'Новая версия данных';
  expect(await f.controller.detail(4, 123)).toMatchObject({ isCurrent: false });
  f.customer.customerType = 'individual';
  expect(
    await f.controller.list(4, new CompanyCheckPageQueryDto()),
  ).toMatchObject({ applicable: false, items: [] });
  expect(f.repository.checkHistory).toHaveBeenCalledTimes(1);
});

it('persists the exact four requested methods with one audit event and handles retry and invalid versions', async () => {
  const f = fixture();
  const data = await f.controller.start(4, f.command, user, req);
  expect(data).toMatchObject({
    checkId: 123,
    state: 'queued',
    hasReport: false,
  });
  expect(f.manager.insert).toHaveBeenCalledWith(
    Call,
    FOCUS_METHODS.map((method) =>
      expect.objectContaining({
        method,
        state: 'queued',
        customerId: 4,
        requestNumber: 1,
      }),
    ),
  );
  expect(f.audit.append).toHaveBeenCalledWith(
    expect.objectContaining({
      action: 'customer.company_check_started',
      details: { checkId: 123 },
    }),
    expect.objectContaining({ userId: user.userId, requestId: req.id }),
    f.manager,
  );
  const persisted = f.repository.create.mock.calls[0]![0] as Check;
  expect(
    f.privacy.decrypt(persisted.encryptedSnapshot, snapshotBinding(persisted)),
  ).toEqual(snapshot);

  f.repository.byRequest.mockResolvedValue(f.row);
  f.customer.version++;
  expect(await f.controller.start(4, f.command, user, req)).toMatchObject({
    checkId: 123,
    isCurrent: false,
  });
  await expect(
    f.controller.start(4, { ...f.command, customerVersion: 2 }, user, req),
  ).rejects.toMatchObject({ code: 'company_check_request_conflict' });
  expect(f.audit.append).toHaveBeenCalledTimes(1);

  f.repository.byRequest.mockResolvedValue(null);
  await expect(
    f.controller.start(4, f.command, user, req),
  ).rejects.toMatchObject({ code: 'company_check_version_conflict' });
  f.repository.active.mockResolvedValue(f.row);
  await expect(
    f.controller.start(4, { ...f.command, customerVersion: 2 }, user, req),
  ).rejects.toMatchObject({ code: 'company_check_active' });
});

it('requires an authorized audit write before revealing a terminal report or an observed response', async () => {
  const f = fixture();
  const history = await f.controller.requests(4, 123, { limit: 10 });
  expect(history).toMatchObject({
    nextCursor: null,
    items: [
      {
        requestId: 55,
        status: 200,
        receivedAt: now.toISOString(),
        retryOfRequestId: 54,
      },
    ],
  });
  expect(JSON.stringify(history)).not.toContain('Синтетическое тело');
  const report = await f.controller.reveal(4, 123, user, req);
  expect(report).toMatchObject({ snapshot, sections: [{ method: 'req' }] });
  expect(report.sections).toHaveLength(1);
  expect(await f.controller.response(4, 123, 55, user, req)).toMatchObject({
    body: 'Синтетическое тело',
    status: 200,
  });
  expect(f.audit.append.mock.calls.map(([event]) => event.action)).toEqual([
    'customer.company_check_report_viewed',
    'customer.company_check_response_viewed',
  ]);

  f.audit.append.mockRejectedValueOnce(new Error('audit unavailable'));
  await expect(f.controller.response(4, 123, 55, user, req)).rejects.toThrow(
    'audit unavailable',
  );
  f.row.state = 'running';
  await expect(f.controller.reveal(4, 123, user, req)).rejects.toMatchObject({
    code: 'company_check_report_pending',
  });
  f.call.outcomeRecordedAt = null;
  await expect(
    f.controller.response(4, 123, 55, user, req),
  ).rejects.toMatchObject({ code: 'company_check_response_not_found' });
  expect(f.audit.append).toHaveBeenCalledTimes(3);
});

it('does not call the service with invalid IDs and keeps history readable when the integration is disabled', async () => {
  const f = fixture(false);
  const args = new CompanyCheckPageQueryDto();
  expect(() => f.controller.requests(4, 2147483648, args)).toThrow(
    BadRequestException,
  );
  expect(() => f.controller.response(4, 123, 0, user, req)).toThrow(
    BadRequestException,
  );
  expect(f.repository.requestHistory).not.toHaveBeenCalled();
  expect(await f.controller.list(4, args)).toMatchObject({
    enabled: false,
    applicable: true,
    nextProviderRequestAt: null,
    items: [{ checkId: 123 }],
  });
  expect(f.repository.nextAvailable).not.toHaveBeenCalled();
  await expect(
    f.controller.start(4, f.command, user, req),
  ).rejects.toMatchObject({ code: 'company_check_disabled' });
  await expect(f.service.detail(4, 123)).resolves.toMatchObject({
    state: 'completed',
  });
});
