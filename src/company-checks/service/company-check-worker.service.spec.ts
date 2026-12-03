import { Logger } from '@nestjs/common';
import { AuditContextFactory } from '../../audit/service/audit-context.factory.js';
import type { AuditWriter } from '../../audit/service/audit-writer.service.js';
import { CustomerPrivacyService } from '../../customers/service/customer-privacy.service.js';
import { parseCompanyChecksConfig } from '../company-checks.config.js';
import {
  FOCUS_POLICY,
  type CompanySnapshot,
  type FocusExchange,
} from '../company-checks.types.js';
import { CompanyCheckProviderStateEntity as Provider } from '../entity/company-check-provider-state.entity.js';
import { CustomerCompanyCheckRequestEntity as Call } from '../entity/customer-company-check-request.entity.js';
import { CustomerCompanyCheckEntity as Check } from '../entity/customer-company-check.entity.js';
import type { FocusClient } from '../provider/focus.client.js';
import {
  CompanyCheckWorkerService,
  reportBinding,
  responseBinding,
  snapshotBinding,
} from './company-check-worker.service.js';

const now = new Date('2026-12-03T06:00:00Z');
const snapshot: CompanySnapshot = {
  inn: '1234567890',
  ogrn: '0123456789012',
  kpp: null,
  companyName: 'Тестовая организация',
  shortName: null,
  legalAddress: null,
};
const requestResult = (): FocusExchange => {
  const json = [
    {
      inn: snapshot.inn,
      ogrn: snapshot.ogrn,
      UL: { legalName: { full: 'Тестовая организация' } },
    },
  ];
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
};

function fixture() {
  const config = parseCompanyChecksConfig({
    FOCUS_ENABLED: true,
    FOCUS_API_KEY: 'synthetic-focus-worker-key',
    FOCUS_DAILY_REQUEST_BUDGET: 2,
  });
  const privacy = new CustomerPrivacyService({
    encryptionKeys: ['synthetic-focus-worker-encryption-key'],
  });
  const provider: Provider = Object.assign(new Provider(), {
    leaseUntil: null,
    leaseToken: null,
    nextRequestAt: null,
    cooldownUntil: null,
    requestDay: '2026-12-02',
    reservedRequestCount: 2,
  });
  const check: Check = Object.assign(new Check(), {
    customerId: 15,
    customerCompanyCheckId: 30,
    requestedMethods: ['req'],
    state: 'queued' as const,
    startedAt: null,
    completedAt: null,
    deadlineAt: null,
    deletedAt: null,
    encryptedReport: null,
  });
  check.encryptedSnapshot = privacy.encrypt(snapshot, snapshotBinding(check));
  const call: Call = Object.assign(new Call(), {
    customerId: 15,
    customerCompanyCheckId: 30,
    customerCompanyCheckRequestId: 82,
    state: 'queued' as const,
    requestNumber: 1,
    method: 'req' as const,
    leaseUntil: null,
    leaseToken: null,
    outcomeRecordedAt: null,
    completedAt: null,
    deletedAt: null,
  });
  const manager = {
    save: vi.fn().mockResolvedValue(undefined),
    insert: vi.fn().mockResolvedValue(undefined),
  };
  const source = {
    transaction: vi.fn(
      async (work: (mgr: typeof manager) => Promise<unknown>) => work(manager),
    ),
  };
  const repository = {
    provider: vi.fn().mockResolvedValue(provider),
    queued: vi.fn().mockResolvedValue(call),
    expiredClaim: vi.fn().mockResolvedValue(null),
    expiredCheck: vi.fn().mockResolvedValue(null),
    lockWorkContext: vi
      .fn()
      .mockResolvedValue({ customer: { deletedAt: null }, check }),
    lockCallForOutcome: vi.fn().mockResolvedValue(call),
    callsForChecks: vi.fn().mockResolvedValue([call]),
    skipQueued: vi.fn().mockResolvedValue(undefined),
  };
  const client = {
    request: vi
      .fn<FocusClient['request']>()
      .mockImplementation(async () => requestResult()),
  };
  const audit = {
    append: vi.fn<AuditWriter['append']>().mockResolvedValue(undefined),
  };
  const worker = (enabled = true) =>
    new CompanyCheckWorkerService(
      source as never,
      repository as never,
      client as never,
      privacy,
      audit as never,
      new AuditContextFactory(),
      { ...config, enabled },
    );
  return {
    provider,
    check,
    call,
    source,
    repository,
    client,
    audit,
    worker,
    privacy,
    manager,
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(now);
});
afterEach(() => vi.useRealTimers());

it('resets the daily budget at UTC rollover and applies exactly one timely response', async () => {
  const f = fixture();
  const worker = f.worker();
  await Promise.all([worker.processOnce(), worker.processOnce()]);
  expect(f.client.request.mock.calls).toEqual([
    ['req', { ogrn: snapshot.ogrn }],
  ]);
  expect(f.provider).toMatchObject({
    requestDay: '2026-12-03',
    reservedRequestCount: 1,
    leaseUntil: null,
    nextRequestAt: new Date(now.getTime() + FOCUS_POLICY.minimumIntervalMs),
  });
  expect(f.call).toMatchObject({
    acceptedForReport: true,
    state: 'succeeded',
    responseStatus: 200,
  });
  expect(
    f.privacy.decrypt(f.call.encryptedResponse!, responseBinding(f.call)),
  ).toEqual({ body: requestResult().body });
  expect(
    f.privacy.decrypt(f.check.encryptedReport!, reportBinding(f.check)),
  ).toMatchObject({
    req: {
      comparisons: expect.arrayContaining([
        { field: 'inn', registryValue: snapshot.inn, status: 'matches' },
      ]),
    },
  });
  expect(f.check).toMatchObject({
    state: 'completed',
    completedAt: now,
    failureCode: null,
  });
  expect(
    f.audit.append.mock.calls.map(([event, actor]) => [
      event.action,
      actor.actorKind,
    ]),
  ).toEqual([
    ['customer.company_check_request_started', 'service'],
    ['customer.company_check_response_recorded', 'service'],
    ['customer.company_check_completed', 'service'],
  ]);
  await worker.processOnce();
  expect(f.client.request).toHaveBeenCalledTimes(1);
});

it('honors Retry-After and the shared budget before claiming more work', async () => {
  const f = fixture();
  f.client.request.mockResolvedValue({
    ...requestResult(),
    status: 429,
    failure: 'rate_limited',
    retryAfterMs: 20_000,
    body: null,
  });
  const worker = f.worker();
  await worker.processOnce();
  expect(f.call).toMatchObject({
    state: 'failed',
    failureCode: 'rate_limited',
    acceptedForReport: false,
  });
  const next = new Date(now.getTime() + 20_000);
  expect(f.provider.cooldownUntil).toEqual(next);
  expect(f.manager.insert).toHaveBeenCalledWith(
    Call,
    expect.objectContaining({
      nextAttemptAt: next,
      retryOfRequestId: 82,
      requestNumber: 2,
      state: 'queued',
    }),
  );
  expect(f.check.state).toBe('running');
  await f.worker().processOnce();
  expect(f.repository.queued).toHaveBeenCalledTimes(1);
  f.provider.reservedRequestCount = 2;
  vi.setSystemTime(next);
  await f.worker().processOnce();
  expect(f.repository.queued).toHaveBeenCalledTimes(1);
});

it('recovers an expired lease and journals its eventual response without applying it', async () => {
  const f = fixture();
  let deliver!: (response: FocusExchange) => void;
  let started!: () => void;
  const reachedProvider = new Promise<void>((resolve) => {
    started = resolve;
  });
  f.client.request.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        deliver = resolve;
        started();
      }),
  );
  const inflight = f.worker().processOnce();
  await reachedProvider;
  expect(f.call.state).toBe('running');
  const replacement = f.worker();
  await replacement.processOnce();
  expect(f.repository.expiredClaim).toHaveBeenCalledTimes(1);
  vi.setSystemTime(now.getTime() + FOCUS_POLICY.leaseMs + 1);
  f.repository.expiredClaim.mockResolvedValueOnce(f.call);
  await replacement.processOnce();
  expect(f.call).toMatchObject({
    state: 'interrupted',
    outcomeRecordedAt: null,
  });
  expect(f.manager.insert).toHaveBeenCalledWith(
    Call,
    expect.objectContaining({ retryOfRequestId: 82, requestNumber: 2 }),
  );
  deliver(requestResult());
  await inflight;
  expect(f.call).toMatchObject({
    state: 'interrupted',
    acceptedForReport: false,
    responseStatus: 200,
  });
  expect(f.check.encryptedReport).toBeNull();
  expect(f.audit.append.mock.calls.at(-1)?.[0]).toMatchObject({
    action: 'customer.company_check_response_recorded',
    details: { late: true, failure: 'interrupted' },
  });
  expect(f.client.request).toHaveBeenCalledTimes(1);
});

it('ends a missed deadline without sending another request', async () => {
  const f = fixture();
  f.check.state = 'running';
  f.check.deadlineAt = now;
  f.repository.expiredCheck.mockResolvedValueOnce(f.check);
  f.repository.callsForChecks.mockResolvedValueOnce([
    Object.assign(new Call(), f.call, { state: 'skipped' }),
  ]);
  await f.worker().processOnce();
  expect(f.repository.skipQueued).toHaveBeenCalledWith(30, now, f.manager);
  expect(f.check).toMatchObject({ state: 'failed', failureCode: 'deadline' });
  expect(f.client.request).not.toHaveBeenCalled();
});

it('starts no timer when disabled, logs only a safe error code and cancels its timer on shutdown', async () => {
  const f = fixture();
  const disabled = f.worker(false);
  disabled.onModuleInit();
  await disabled.processOnce();
  await vi.advanceTimersByTimeAsync(1000);
  expect(f.source.transaction).not.toHaveBeenCalled();

  const worker = f.worker();
  const log = vi
    .spyOn(Logger.prototype, 'warn')
    .mockImplementation(() => undefined);
  f.repository.provider.mockRejectedValueOnce(
    new Error('private failure with credential'),
  );
  try {
    worker.onModuleInit();
    await vi.advanceTimersByTimeAsync(1000);
    expect(log).toHaveBeenCalledWith({
      message: 'Company check worker operation failed',
      errorCode: 'internal_error',
    });
  } finally {
    worker.onModuleDestroy();
  }
  await vi.advanceTimersByTimeAsync(2000);
  expect(f.source.transaction).toHaveBeenCalledTimes(1);
});
