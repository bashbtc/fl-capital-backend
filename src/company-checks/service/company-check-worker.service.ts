import {
  Inject,
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import { DataSource, type EntityManager } from 'typeorm';
import { AuditContextFactory } from '../../audit/service/audit-context.factory.js';
import { AuditWriter } from '../../audit/service/audit-writer.service.js';
import { safeErrorDetails } from '../../errors/application-error.js';
import {
  companyChecksConfig,
  type RegisteredCompanyChecksConfig,
} from '../company-checks.config.js';
import { interpretFocus } from '../company-checks.rules.js';
import {
  FOCUS_POLICY,
  type CompanySnapshot,
  type FocusExchange,
  type FocusFailure,
  type FocusReportSections,
} from '../company-checks.types.js';
import { CustomerCompanyCheckEntity } from '../entity/customer-company-check.entity.js';
import { CustomerCompanyCheckRequestEntity } from '../entity/customer-company-check-request.entity.js';
import { CompanyCheckProviderStateEntity } from '../entity/company-check-provider-state.entity.js';
import { CompanyCheckRepository } from '../repository/company-check.repository.js';
import { FocusClient } from '../provider/focus.client.js';
import { CustomerPrivacyService } from '../../customers/service/customer-privacy.service.js';

type Check = CustomerCompanyCheckEntity;
type Call = CustomerCompanyCheckRequestEntity;
type Provider = CompanyCheckProviderStateEntity;
interface Claim {
  row: Call;
  token: string;
  snapshot: CompanySnapshot;
}

export function snapshotBinding(row: Check): string {
  return [
    'company-check-snapshot',
    row.customerId,
    row.customerCompanyCheckId,
  ].join(':');
}
export function reportBinding(row: Check): string {
  return [
    'company-check-report',
    row.customerId,
    row.customerCompanyCheckId,
  ].join(':');
}
export function responseBinding(row: Call): string {
  return [
    'company-check-response',
    row.customerId,
    row.customerCompanyCheckId,
    row.customerCompanyCheckRequestId,
  ].join(':');
}
export function checkHash(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}
const after = (date: Date, ms: number) => new Date(date.getTime() + ms);
const active = (row: Check) =>
  row.state === 'queued' || row.state === 'running';
const retriable = (code: FocusFailure | null) =>
  code === 'rate_limited' ||
  code === 'timeout' ||
  code === 'unavailable' ||
  code === 'interrupted';
const backoff = (request: Call) =>
  1000 * 2 ** request.requestNumber + Math.floor(Math.random() * 500);

@Injectable()
export class CompanyCheckWorkerService
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(CompanyCheckWorkerService.name);
  private timer?: ReturnType<typeof setInterval>;
  private processing = false;

  constructor(
    private readonly source: DataSource,
    private readonly repository: CompanyCheckRepository,
    private readonly focus: FocusClient,
    private readonly privacy: CustomerPrivacyService,
    private readonly audit: AuditWriter,
    private readonly actors: AuditContextFactory,
    @Inject(companyChecksConfig.KEY)
    private readonly config: RegisteredCompanyChecksConfig,
  ) {}

  onModuleInit(): void {
    if (!this.config.enabled) return;
    this.timer = setInterval(() => {
      void this.processOnce().catch((error: unknown) => {
        this.logger.warn({
          message: 'Company check worker operation failed',
          ...safeErrorDetails(error),
        });
      });
    }, 1000);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  async processOnce(): Promise<void> {
    if (!this.config.enabled || this.processing) return;
    this.processing = true;
    try {
      const claim = await this.claim();
      if (!claim) return;
      const result = await this.focus.request(claim.row.method, {
        ogrn: claim.snapshot.ogrn,
      });
      await this.record(claim, result);
    } finally {
      this.processing = false;
    }
  }

  private worker(token: string) {
    return this.actors.fromService('kontur-focus-worker', token);
  }

  private async claim(): Promise<Claim | null> {
    return this.source.transaction(async (manager) => {
      const provider = await this.repository.provider(manager);
      const now = new Date();
      if (provider.leaseUntil && provider.leaseUntil > now) return null;

      const abandoned = await this.repository.expiredClaim(now, manager);
      if (abandoned) {
        await this.recoverAbandoned(abandoned, provider, now, manager);
        return null;
      }
      const expired = await this.repository.expiredCheck(now, manager);
      if (expired) {
        const { check } = await this.repository.lockWorkContext(
          expired.customerId,
          expired.customerCompanyCheckId,
          manager,
        );
        if (check && !check.deletedAt && active(check)) {
          await this.repository.skipQueued(
            check.customerCompanyCheckId,
            now,
            manager,
          );
          await this.finish(check, 'deadline', now, randomUUID(), manager);
        }
        return null;
      }

      if (
        (provider.cooldownUntil && provider.cooldownUntil > now) ||
        (provider.nextRequestAt && provider.nextRequestAt > now)
      )
        return null;
      const day = now.toISOString().slice(0, 10);
      const count =
        provider.requestDay === day ? provider.reservedRequestCount : 0;
      if (count >= this.config.dailyBudget) return null;

      const candidate = await this.repository.queued(now, manager);
      if (!candidate) return null;
      const { customer, check } = await this.repository.lockWorkContext(
        candidate.customerId,
        candidate.customerCompanyCheckId,
        manager,
      );
      const row = await this.repository.lockCallForOutcome(
        candidate.customerId,
        candidate.customerCompanyCheckId,
        candidate.customerCompanyCheckRequestId,
        manager,
      );
      if (
        !customer ||
        customer.deletedAt ||
        !check ||
        check.deletedAt ||
        !active(check) ||
        !row ||
        row.deletedAt ||
        row.state !== 'queued'
      )
        return null;

      const token = randomUUID(),
        leaseUntil = after(now, FOCUS_POLICY.leaseMs);
      const snapshot = this.privacy.decrypt<CompanySnapshot>(
        check.encryptedSnapshot,
        snapshotBinding(check),
      );
      check.state = 'running';
      check.startedAt ??= now;
      check.deadlineAt ??= after(now, FOCUS_POLICY.deadlineMs);
      row.state = 'running';
      row.startedAt = now;
      row.leaseUntil = leaseUntil;
      row.leaseToken = token;
      provider.requestDay = day;
      provider.reservedRequestCount = count + 1;
      provider.leaseToken = token;
      provider.leaseUntil = leaseUntil;
      provider.nextRequestAt = after(now, FOCUS_POLICY.minimumIntervalMs);
      await manager.save(check);
      await manager.save(row);
      await manager.save(provider);
      await this.audit.append(
        {
          action: 'customer.company_check_request_started',
          payloadVersion: 1,
          resourceId: String(row.customerId),
          details: {
            checkId: row.customerCompanyCheckId,
            requestId: row.customerCompanyCheckRequestId,
            method: row.method,
          },
        },
        this.worker(token),
        manager,
      );
      return { row, token, snapshot };
    });
  }

  private async recoverAbandoned(
    candidate: Call,
    provider: Provider,
    now: Date,
    manager: EntityManager,
  ): Promise<void> {
    const { check, customer } = await this.repository.lockWorkContext(
      candidate.customerId,
      candidate.customerCompanyCheckId,
      manager,
    );
    const row = await this.repository.lockCallForOutcome(
      candidate.customerId,
      candidate.customerCompanyCheckId,
      candidate.customerCompanyCheckRequestId,
      manager,
    );
    if (!row || row.state !== 'running') return;
    row.state = 'interrupted';
    row.completedAt = now;
    row.failureCode = 'interrupted';
    await manager.save(row);
    const token = row.leaseToken ?? randomUUID();
    await this.release(provider, token, manager);
    await this.observe(row, token, 'interrupted', false, manager);
    // The actual outcome is still null. A late response can append it once.
    if (
      check &&
      !check.deletedAt &&
      customer &&
      !customer.deletedAt &&
      active(check)
    )
      await this.continueOrFinish(
        check,
        row,
        'interrupted',
        null,
        now,
        token,
        manager,
      );
  }

  private async record(claim: Claim, exchange: FocusExchange): Promise<void> {
    const parsed = exchange.failure
      ? null
      : interpretFocus(claim.row.method, exchange.json, claim.snapshot);
    const failure = exchange.failure ?? parsed?.failure ?? null;
    const section = parsed?.section ?? null;
    await this.source.transaction(async (manager) => {
      const provider = await this.repository.provider(manager);
      const { row: issued, token } = claim;
      const { customer, check } = await this.repository.lockWorkContext(
        issued.customerId,
        issued.customerCompanyCheckId,
        manager,
      );
      const row = await this.repository.lockCallForOutcome(
        issued.customerId,
        issued.customerCompanyCheckId,
        issued.customerCompanyCheckRequestId,
        manager,
      );
      if (!row || row.outcomeRecordedAt || row.leaseToken !== token) return;
      const now = new Date();
      const owned = provider.leaseToken === token && row.state === 'running';
      const accepted =
        owned &&
        !!row.leaseUntil &&
        row.leaseUntil > now &&
        !!customer &&
        !customer.deletedAt &&
        !!check &&
        !check.deletedAt &&
        !row.deletedAt &&
        active(check);
      const timely = accepted && !!check.deadlineAt && check.deadlineAt > now;
      row.receivedAt = exchange.receivedAt;
      row.outcomeRecordedAt = now;
      row.responseStatus = exchange.status;
      row.responseContentType = exchange.contentType;
      row.failureCode = timely ? failure : (failure ?? 'interrupted');
      row.truncated = exchange.truncated;
      row.completedAt ??= now;
      row.acceptedForReport = timely && section !== null;
      if (exchange.body !== null) {
        row.encryptedResponse = this.privacy.encrypt(
          { body: exchange.body },
          responseBinding(row),
        );
        row.responseHash = checkHash(exchange.body);
      }
      if (owned || row.state === 'running')
        row.state = timely ? (failure ? 'failed' : 'succeeded') : 'interrupted';
      await manager.save(row);
      if (owned && failure === 'rate_limited') {
        provider.cooldownUntil = after(
          now,
          exchange.retryAfterMs ?? backoff(row),
        );
      }
      await this.release(provider, token, manager);
      await this.observe(row, token, row.failureCode, !timely, manager);

      if (
        !check ||
        !active(check) ||
        check.deletedAt ||
        !customer ||
        customer.deletedAt ||
        !owned
      )
        return;
      if (!timely) {
        await this.continueOrFinish(
          check,
          row,
          check.deadlineAt && check.deadlineAt <= now
            ? 'deadline'
            : 'interrupted',
          null,
          now,
          token,
          manager,
        );
        return;
      }
      if (section) {
        const report = check.encryptedReport
          ? this.privacy.decrypt<FocusReportSections>(
              check.encryptedReport,
              reportBinding(check),
            )
          : {};
        report[row.method] = section;
        check.encryptedReport = this.privacy.encrypt(
          report,
          reportBinding(check),
        );
        await manager.save(check);
      }
      await this.continueOrFinish(
        check,
        row,
        failure,
        exchange.retryAfterMs,
        now,
        token,
        manager,
      );
    });
  }

  private async observe(
    row: Call,
    token: string,
    failure: FocusFailure | null,
    late: boolean,
    manager: EntityManager,
  ): Promise<void> {
    await this.audit.append(
      {
        action: 'customer.company_check_response_recorded',
        payloadVersion: 1,
        resourceId: String(row.customerId),
        details: {
          checkId: row.customerCompanyCheckId,
          requestId: row.customerCompanyCheckRequestId,
          method: row.method,
          late,
          ...(failure ? { failure } : {}),
        },
      },
      this.worker(token),
      manager,
    );
  }

  private async release(
    provider: Provider,
    token: string,
    manager: EntityManager,
  ): Promise<void> {
    if (provider.leaseToken !== token) return;
    provider.leaseToken = null;
    provider.leaseUntil = null;
    await manager.save(provider);
  }

  private async continueOrFinish(
    check: Check,
    row: Call,
    failure: FocusFailure | null,
    retryAfter: number | null,
    now: Date,
    token: string,
    manager: EntityManager,
  ): Promise<void> {
    const next = after(now, retryAfter ?? backoff(row));
    if (
      retriable(failure) &&
      row.requestNumber < FOCUS_POLICY.maximumAttempts &&
      check.deadlineAt &&
      next < check.deadlineAt
    ) {
      await manager.insert(CustomerCompanyCheckRequestEntity, {
        customerId: row.customerId,
        customerCompanyCheckId: row.customerCompanyCheckId,
        method: row.method,
        requestNumber: row.requestNumber + 1,
        retryOfRequestId: row.customerCompanyCheckRequestId,
        state: 'queued',
        nextAttemptAt: next,
      });
      return;
    }
    if ((row.method === 'req' && failure) || failure === 'deadline') {
      await this.repository.skipQueued(
        check.customerCompanyCheckId,
        now,
        manager,
      );
    }
    await this.finish(check, failure, now, token, manager);
  }

  private async finish(
    check: Check,
    failure: FocusFailure | null,
    now: Date,
    token: string,
    manager: EntityManager,
  ): Promise<void> {
    const rows = await this.repository.callsForChecks(
      [check.customerCompanyCheckId],
      manager,
    );
    const latest = new Map(rows.map((row) => [row.method, row]));
    if (
      [...latest.values()].some(
        (row) => row.state === 'queued' || row.state === 'running',
      )
    )
      return;
    const completed = check.requestedMethods.every(
      (method) => latest.get(method)?.state === 'succeeded',
    );
    check.state = completed
      ? 'completed'
      : check.encryptedReport
        ? 'partial'
        : 'failed';
    check.failureCode = completed
      ? null
      : (failure ??
        [...latest.values()].find((row) => row.failureCode)?.failureCode ??
        'invalid_response');
    check.completedAt = now;
    await manager.save(check);
    await this.audit.append(
      {
        action:
          check.state === 'failed'
            ? 'customer.company_check_failed'
            : 'customer.company_check_completed',
        payloadVersion: 1,
        resourceId: String(check.customerId),
        details: {
          checkId: check.customerCompanyCheckId,
          ...(check.failureCode ? { failure: check.failureCode } : {}),
        },
      },
      this.worker(token),
      manager,
    );
  }
}
