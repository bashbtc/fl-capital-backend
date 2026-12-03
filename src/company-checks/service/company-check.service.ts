import { Inject, Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import type { UserAuditContext } from '../../audit/audit.types.js';
import { AuditWriter } from '../../audit/service/audit-writer.service.js';
import type { CustomerEntity } from '../../customers/entity/customer.entity.js';
import { CustomerRepository } from '../../customers/repository/customer.repository.js';
import { CustomerPrivacyService } from '../../customers/service/customer-privacy.service.js';
import {
  companyChecksConfig,
  type RegisteredCompanyChecksConfig,
} from '../company-checks.config.js';
import { CompanyCheckError } from '../company-checks.errors.js';
import { validateCompanyIdentifiers } from '../company-checks.rules.js';
import {
  FOCUS_METHODS,
  FOCUS_POLICY,
  type CompanySnapshot,
  type FocusReportSections,
} from '../company-checks.types.js';
import type {
  CompanyCallDto,
  CompanyCallRevealDto,
  CompanyCallsPageDto,
  CompanyCheckDto,
  CompanyCheckPageQueryDto,
  CompanyCheckRevealDto,
  CompanyChecksPageDto,
  StartCompanyCheckDto,
} from '../dto/company-check.dto.js';
import { CustomerCompanyCheckEntity as Check } from '../entity/customer-company-check.entity.js';
import { CustomerCompanyCheckRequestEntity as Call } from '../entity/customer-company-check-request.entity.js';
import { CompanyCheckRepository } from '../repository/company-check.repository.js';
import {
  checkHash,
  reportBinding,
  responseBinding,
  snapshotBinding,
} from './company-check-worker.service.js';

function subject(customer: CustomerEntity): CompanySnapshot {
  return {
    inn: customer.inn,
    ogrn: customer.ogrn ?? '',
    kpp: customer.kpp,
    companyName: customer.companyName ?? '',
    shortName: customer.shortName,
    legalAddress: customer.legalAddress,
  };
}

function requireCompany(customer: CustomerEntity): void {
  if (customer.customerType !== 'company')
    throw new CompanyCheckError('company_check_not_applicable');
}
const reportReady = (row: Check) =>
  !!row.encryptedReport &&
  (row.state === 'completed' || row.state === 'partial');
const iso = (value: Date | null | undefined) => value?.toISOString() ?? null;

function callView(row: Call): CompanyCallDto {
  return {
    requestId: row.customerCompanyCheckRequestId,
    retryOfRequestId: row.retryOfRequestId,
    method: row.method,
    state: row.state,
    attempt: row.requestNumber,
    failure: row.failureCode,
    receivedAt: iso(row.receivedAt),
    observedAt: iso(row.outcomeRecordedAt),
    status: row.responseStatus,
    truncated: row.truncated,
    acceptedForReport: row.acceptedForReport,
  };
}

@Injectable()
export class CompanyCheckService {
  constructor(
    private readonly source: DataSource,
    private readonly customers: CustomerRepository,
    private readonly repository: CompanyCheckRepository,
    private readonly privacy: CustomerPrivacyService,
    private readonly audit: AuditWriter,
    @Inject(companyChecksConfig.KEY)
    private readonly config: RegisteredCompanyChecksConfig,
  ) {}

  private async views(
    rows: Check[],
    customer: CustomerEntity,
    manager?: EntityManager,
  ): Promise<CompanyCheckDto[]> {
    const calls = await this.repository.callsForChecks(
      rows.map((row) => row.customerCompanyCheckId),
      manager,
    );
    const authors = await this.repository.authors(
      rows.map((row) => row.createdBy),
      manager,
    );
    const snapshotHash = checkHash(JSON.stringify(subject(customer)));
    return rows.map((row) => {
      const relevant = calls.filter(
        (call) => call.customerCompanyCheckId === row.customerCompanyCheckId,
      );
      const latest = new Map(relevant.map((call) => [call.method, call]));
      return {
        checkId: row.customerCompanyCheckId,
        customerVersion: row.customerVersion,
        createdBy: row.createdBy,
        author: authors.get(row.createdBy) ?? null,
        createdAt: row.createdAt.toISOString(),
        startedAt: iso(row.startedAt),
        completedAt: iso(row.completedAt),
        state: row.state,
        failure: row.failureCode,
        isCurrent:
          row.customerVersion === customer.version &&
          row.snapshotHash === snapshotHash,
        hasReport: reportReady(row),
        methods: row.requestedMethods.flatMap((method) => {
          const entry = latest.get(method);
          return entry
            ? [
                {
                  method,
                  state: entry.state,
                  attempt: entry.requestNumber,
                  failure: entry.failureCode,
                },
              ]
            : [];
        }),
      };
    });
  }

  async list(
    id: number,
    query: CompanyCheckPageQueryDto,
  ): Promise<CompanyChecksPageDto> {
    const customer = await this.customers.requireCustomer(id);
    if (customer.customerType !== 'company')
      return {
        enabled: this.config.enabled,
        applicable: false,
        nextProviderRequestAt: null,
        items: [],
        nextCursor: null,
      };
    const rows = await this.repository.checkHistory(
      id,
      query.cursor,
      query.limit + 1,
    );
    const page = rows.slice(0, query.limit);
    return {
      enabled: this.config.enabled,
      applicable: true,
      nextProviderRequestAt: this.config.enabled
        ? iso(
            await this.repository.nextAvailable(
              this.config.dailyBudget,
              new Date(),
            ),
          )
        : null,
      items: await this.views(page, customer),
      nextCursor:
        rows.length > query.limit ? page.at(-1)!.customerCompanyCheckId : null,
    };
  }

  async detail(id: number, checkId: number): Promise<CompanyCheckDto> {
    const customer = await this.customers.requireCustomer(id);
    const row = await this.repository.requireCheck(id, checkId);
    return (await this.views([row], customer))[0]!;
  }

  async start(
    id: number,
    input: StartCompanyCheckDto,
    actor: UserAuditContext,
  ): Promise<CompanyCheckDto> {
    return this.source.transaction(async (manager) => {
      const customer = await this.customers.requireCustomer(id, manager, true);
      requireCompany(customer);
      const requestHash = checkHash(
        JSON.stringify([id, actor.userId, input.customerVersion]),
      );
      const previous = await this.repository.byRequest(
        id,
        input.requestId,
        manager,
      );
      if (previous) {
        if (previous.deletedAt || previous.requestHash !== requestHash)
          throw new CompanyCheckError('company_check_request_conflict');
        return (await this.views([previous], customer, manager))[0]!;
      }
      if (!this.config.enabled)
        throw new CompanyCheckError('company_check_disabled');
      if (customer.version !== input.customerVersion)
        throw new CompanyCheckError('company_check_version_conflict');
      if (await this.repository.active(id, manager))
        throw new CompanyCheckError('company_check_active');
      const original = subject(customer);
      validateCompanyIdentifiers(original);
      const row = manager.create(Check, {
        customerCompanyCheckId: await this.repository.nextCheckId(manager),
        customerId: id,
        customerVersion: customer.version,
        createdBy: actor.userId,
        requestId: input.requestId,
        requestHash,
        policyVersion: FOCUS_POLICY.version,
        requestedMethods: [...FOCUS_METHODS],
        reportSchemaVersion: FOCUS_POLICY.reportVersion,
        state: 'queued',
        snapshotHash: checkHash(JSON.stringify(original)),
        encryptedReport: null,
        startedAt: null,
        completedAt: null,
        failureCode: null,
        createdAt: new Date(),
      });
      row.encryptedSnapshot = this.privacy.encrypt(
        original,
        snapshotBinding(row),
      );
      await this.repository.create(row, manager);
      await manager.insert(
        Call,
        FOCUS_METHODS.map((method) => ({
          customerId: id,
          customerCompanyCheckId: row.customerCompanyCheckId,
          method,
          requestNumber: 1,
          state: 'queued' as const,
          nextAttemptAt: row.createdAt,
        })),
      );
      await this.audit.append(
        {
          action: 'customer.company_check_started',
          payloadVersion: 1,
          resourceId: String(id),
          details: { checkId: row.customerCompanyCheckId },
        },
        actor,
        manager,
      );
      return (await this.views([row], customer, manager))[0]!;
    });
  }

  async reveal(
    id: number,
    checkId: number,
    actor: UserAuditContext,
  ): Promise<CompanyCheckRevealDto> {
    return this.source.transaction(async (manager) => {
      const customer = await this.customers.requireCustomer(id, manager, true);
      const row = await this.repository.requireCheck(id, checkId, manager);
      if (!row.encryptedReport || !reportReady(row))
        throw new CompanyCheckError('company_check_report_pending');
      const sections = this.privacy.decrypt<FocusReportSections>(
        row.encryptedReport,
        reportBinding(row),
      );
      const snapshot = this.privacy.decrypt<CompanySnapshot>(
        row.encryptedSnapshot,
        snapshotBinding(row),
      );
      await this.audit.append(
        {
          action: 'customer.company_check_report_viewed',
          payloadVersion: 1,
          resourceId: String(id),
          details: { checkId },
        },
        actor,
        manager,
      );
      return {
        schemaVersion: row.reportSchemaVersion,
        check: (await this.views([row], customer, manager))[0]!,
        snapshot,
        sections: row.requestedMethods.flatMap((method) =>
          sections[method] ? [{ method, ...sections[method] }] : [],
        ),
      };
    });
  }

  async requests(
    id: number,
    checkId: number,
    query: CompanyCheckPageQueryDto,
  ): Promise<CompanyCallsPageDto> {
    await this.customers.requireCustomer(id);
    await this.repository.requireCheck(id, checkId);
    const rows = await this.repository.requestHistory(
      checkId,
      query.cursor,
      query.limit + 1,
    );
    const page = rows.slice(0, query.limit);
    return {
      items: page.map(callView),
      nextCursor:
        rows.length > query.limit
          ? page.at(-1)!.customerCompanyCheckRequestId
          : null,
    };
  }

  async response(
    id: number,
    checkId: number,
    requestId: number,
    actor: UserAuditContext,
  ): Promise<CompanyCallRevealDto> {
    return this.source.transaction(async (manager) => {
      await this.customers.requireCustomer(id, manager, true);
      await this.repository.requireCheck(id, checkId, manager);
      const row = await this.repository.requestForDisclosure(
        id,
        checkId,
        requestId,
        manager,
      );
      if (!row.outcomeRecordedAt)
        throw new CompanyCheckError('company_check_response_not_found');
      const body = row.encryptedResponse
        ? this.privacy.decrypt<{ body: string }>(
            row.encryptedResponse,
            responseBinding(row),
          ).body
        : null;
      await this.audit.append(
        {
          action: 'customer.company_check_response_viewed',
          payloadVersion: 1,
          resourceId: String(id),
          details: { checkId, requestId },
        },
        actor,
        manager,
      );
      return Object.assign(callView(row), {
        contentType: row.responseContentType,
        body,
      });
    });
  }
}
