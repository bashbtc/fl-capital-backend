import {
  Injectable,
  Inject,
  type OnModuleInit,
  type OnModuleDestroy,
  Logger,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { DataSource, type EntityManager } from 'typeorm';
import { kycConfig, type RegisteredKycConfig } from '../kyc.config.js';
import { KycError } from '../kyc.errors.js';
import { KycRepository } from '../repository/kyc.repository.js';
import { BeorgClient } from '../provider/beorg.client.js';
import { CustomerKycCheckEntity } from '../entity/customer-kyc-check.entity.js';
import { CustomerKycExchangeEntity } from '../entity/customer-kyc-exchange.entity.js';
import type { BeorgExchange } from '../provider/beorg.client.js';
import { CustomerRepository } from '../../customers/repository/customer.repository.js';
import { CustomerPrivacyService } from '../../customers/service/customer-privacy.service.js';
import { DocumentRepository } from '../../documents/repository/document.repository.js';
import { DocumentStorageService } from '../../documents/service/document-storage.service.js';
import { IdentityDocumentTypeEntity } from '../../customers/entity/identity-document-type.entity.js';
import { AuditWriter } from '../../audit/service/audit-writer.service.js';
import { AuditContextFactory } from '../../audit/service/audit-context.factory.js';
import type {
  AuditContext,
  UserAuditContext,
} from '../../audit/audit.types.js';
import { safeErrorDetails } from '../../errors/application-error.js';
import {
  prepareKycSnapshot,
  parseBeorgReport,
  decodeKycCursor,
  kycCursor,
} from '../kyc-rules.js';
import type { KycSnapshot, KycReport } from '../kyc.types.js';
import type { KycAction } from '../kyc-audit.definitions.js';
import type {
  StartKycDto,
  KycCheckDto,
  KycPageDto,
  KycReportDto,
  KycExchangePageDto,
  KycExchangeRevealDto,
} from '../dto/kyc.dto.js';

@Injectable()
export class KycService implements OnModuleInit, OnModuleDestroy {
  private timer?: NodeJS.Timeout;
  private running: Promise<void> | null = null;
  private readonly logger = new Logger(KycService.name);
  constructor(
    private readonly source: DataSource,
    private readonly repository: KycRepository,
    private readonly customers: CustomerRepository,
    private readonly documents: DocumentRepository,
    private readonly storage: DocumentStorageService,
    private readonly privacy: CustomerPrivacyService,
    private readonly provider: BeorgClient,
    private readonly audit: AuditWriter,
    private readonly contexts: AuditContextFactory,
    @Inject(kycConfig.KEY) private readonly config: RegisteredKycConfig,
  ) {}

  onModuleInit(): void {
    if (!this.config.enabled) return;
    this.timer = setInterval(() => {
      void this.processNext();
    }, 1500);
    this.timer.unref();
  }
  async onModuleDestroy(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    await this.running;
  }

  async start(
    id: number,
    input: StartKycDto,
    context: UserAuditContext,
  ): Promise<KycCheckDto> {
    if (!this.config.enabled) throw new KycError('kyc_disabled');
    const row = await this.source.transaction(async (manager) => {
      const customer = await this.customers.requireCustomer(id, manager, true);
      if (customer.version !== input.version)
        throw new KycError('kyc_version_conflict');
      const person = await this.customers.requirePerson(
        id,
        input.personId,
        manager,
      );
      const document = await this.customers.currentIdentity(
        id,
        input.personId,
        manager,
      );
      if (
        !document ||
        document.customerIdentityDocumentId !== input.identityDocumentId
      )
        throw new KycError('kyc_version_conflict');
      const type = await manager.findOneByOrFail(IdentityDocumentTypeEntity, {
        identityDocumentTypeId: document.documentTypeId,
      });
      const file = await this.documents.requireFile(id, input.fileId, manager);
      if (
        file.customerPersonId !== person.customerPersonId ||
        file.kind !== 'identity' ||
        file.state !== 'available' ||
        !['image/jpeg', 'image/png', 'application/pdf'].includes(
          file.mimeType,
        ) ||
        file.sizeBytes < 10240 ||
        file.sizeBytes > 5 * 1024 * 1024
      )
        throw new KycError('kyc_file_invalid');
      const details = this.privacy.decrypt<Record<string, unknown>>(
        document.encryptedDetails,
        `identity:${id}:${person.customerPersonId}`,
      );
      const snapshot = prepareKycSnapshot(
        person,
        details,
        type.code,
        customer.customerType === 'company' ? null : customer.inn,
      );
      const checkId = randomUUID();
      const created = await this.repository.create(
        manager,
        manager.create(CustomerKycCheckEntity, {
          customerKycCheckId: checkId,
          customerId: id,
          customerPersonId: person.customerPersonId,
          customerIdentityDocumentId: document.customerIdentityDocumentId,
          documentFileId: file.documentFileId,
          customerVersion: customer.version,
          personVersion: person.version,
          state: 'queued',
          createdBy: context.userId,
          encryptedSnapshot: this.privacy.encrypt(
            snapshot,
            `kyc-input:${checkId}`,
          ),
        }),
      );
      await this.event(manager, 'customer.kyc_requested', created, context);
      return created;
    });
    return this.publicCheck(row);
  }

  async list(
    customerId: number,
    personId: number,
    cursor?: string,
  ): Promise<KycPageDto> {
    await this.customers.requireCustomer(customerId);
    await this.customers.requirePerson(customerId, personId);
    const rows = await this.repository.list(
      customerId,
      personId,
      decodeKycCursor(cursor),
    );
    const page = rows.slice(0, 20);
    return {
      enabled: this.config.enabled,
      nextCursor: rows.length > 20 ? kycCursor(page.at(-1)!) : null,
      items: await Promise.all(page.map((row) => this.publicCheck(row))),
    };
  }
  async exchanges(
    customerId: number,
    checkId: string,
    cursor?: string,
  ): Promise<KycExchangePageDto> {
    await this.customers.requireCustomer(customerId);
    const check = await this.repository.require(customerId, checkId);
    await this.customers.requirePerson(customerId, check.customerPersonId);
    const rows = await this.repository.exchanges(
        checkId,
        decodeKycCursor(cursor),
      ),
      page = rows.slice(0, 20);
    return {
      items: page.map((row) => ({
        exchangeId: row.customerKycExchangeId,
        operation: row.operation,
        responseStatus: row.responseStatus,
        errorCode: row.errorCode,
        truncated: row.truncated,
        receivedAt: row.receivedAt.toISOString(),
      })),
      nextCursor: rows.length > 20 ? kycCursor(page.at(-1)!) : null,
    };
  }
  async revealExchange(
    customerId: number,
    checkId: string,
    exchangeId: string,
    context: UserAuditContext,
  ): Promise<KycExchangeRevealDto> {
    return this.source.transaction(async (manager) => {
      await this.customers.requireCustomer(customerId, manager, true);
      const check = await this.repository.require(customerId, checkId, manager);
      await this.customers.requirePerson(
        customerId,
        check.customerPersonId,
        manager,
      );
      const exchange = await this.repository.requireExchange(
        checkId,
        exchangeId,
        manager,
      );
      const value = this.privacy.decrypt<BeorgExchange>(
        exchange.encryptedResponse,
        `kyc-exchange:${checkId}:${exchangeId}`,
      );
      await this.event(
        manager,
        'customer.kyc_response_viewed',
        check,
        context,
        exchangeId,
        exchange.errorCode,
      );
      return {
        exchangeId,
        operation: exchange.operation,
        responseStatus: exchange.responseStatus,
        errorCode: exchange.errorCode,
        truncated: exchange.truncated,
        receivedAt: exchange.receivedAt.toISOString(),
        responseBody: value.responseBody,
      };
    });
  }
  private async recordExchange(
    row: CustomerKycCheckEntity,
    value: BeorgExchange,
    context: AuditContext,
  ): Promise<void> {
    await this.source.transaction(async (manager) => {
      const id = randomUUID();
      await this.repository.recordExchange(
        manager,
        manager.create(CustomerKycExchangeEntity, {
          customerKycExchangeId: id,
          customerKycCheckId: row.customerKycCheckId,
          operation: value.operation,
          responseStatus: value.responseStatus,
          errorCode: value.errorCode,
          truncated: value.truncated,
          receivedAt: new Date(value.receivedAt),
          encryptedResponse: this.privacy.encrypt(
            value,
            `kyc-exchange:${row.customerKycCheckId}:${id}`,
          ),
        }),
      );
      await this.event(
        manager,
        'customer.kyc_response_received',
        row,
        context,
        id,
        value.errorCode,
      );
    });
  }
  async reveal(
    customerId: number,
    checkId: string,
    context: UserAuditContext,
  ): Promise<KycReportDto> {
    return this.source.transaction(async (manager) => {
      await this.customers.requireCustomer(customerId, manager, true);
      const row = await this.repository.require(customerId, checkId, manager);
      await this.customers.requirePerson(
        customerId,
        row.customerPersonId,
        manager,
      );
      if (!row.encryptedReport) throw new KycError('kyc_report_pending');
      const report = this.privacy.decrypt<KycReport>(
        row.encryptedReport,
        `kyc-report:${checkId}`,
      );
      await this.event(manager, 'customer.kyc_report_viewed', row, context);
      return {
        fraudDescription: report.fraudDescription ?? null,
        checks: report.checks,
        comparisons: report.comparisons.map((item) => ({
          ...item,
          entered: report.snapshot[item.field] ?? null,
          recognized: report.fields[item.field] ?? null,
        })),
      };
    });
  }
  async resolve(
    customerId: number,
    checkId: string,
    context: UserAuditContext,
  ): Promise<KycCheckDto> {
    const row = await this.source.transaction(async (manager) => {
      await this.customers.requireCustomer(customerId, manager, true);
      const row = await this.repository.require(
        customerId,
        checkId,
        manager,
        true,
      );
      if (row.state !== 'uncertain') throw new KycError('kyc_version_conflict');
      const updated = await this.repository.update(manager, row, {
        state: 'failed',
        completedAt: new Date(),
        leaseUntil: null,
      });
      await this.event(
        manager,
        'customer.kyc_submission_resolved',
        updated,
        context,
      );
      return updated;
    });
    return this.publicCheck(row);
  }
  private async publicCheck(row: CustomerKycCheckEntity): Promise<KycCheckDto> {
    return {
      checkId: row.customerKycCheckId,
      customerId: row.customerId,
      personId: row.customerPersonId,
      identityDocumentId: row.customerIdentityDocumentId,
      fileId: row.documentFileId,
      fileName: await this.repository.fileName(row.documentFileId),
      state: row.state,
      stale: !(await this.repository.isCurrent(row)),
      createdBy: row.createdBy,
      createdAt: row.createdAt.toISOString(),
      completedAt: row.completedAt?.toISOString() ?? null,
      errorCode: row.failureCode ?? null,
      checks: row.summary?.checks ?? [],
      comparisons: row.summary?.comparisons ?? [],
    };
  }
  private event(
    manager: EntityManager,
    action: KycAction,
    row: CustomerKycCheckEntity,
    context: AuditContext,
    exchangeId?: string,
    errorCode?: string | null,
  ): Promise<void> {
    return this.audit.append(
      {
        action,
        payloadVersion: 1,
        resourceId: String(row.customerId),
        details: {
          checkId: row.customerKycCheckId,
          personId: row.customerPersonId,
          state: row.state,
          errorCode:
            errorCode === undefined ? (row.failureCode ?? null) : errorCode,
          ...(exchangeId ? { exchangeId } : {}),
        },
      },
      context,
      manager,
    );
  }
  processNext(): Promise<void> {
    if (!this.config.enabled || this.running)
      return this.running ?? Promise.resolve();
    this.running = this.work()
      .catch((error) => {
        this.logger.warn(safeErrorDetails(error), 'KYC processing failed');
      })
      .finally(() => {
        this.running = null;
      });
    return this.running;
  }
  private async work(): Promise<void> {
    const context = this.contexts.fromService('beorg-kyc', randomUUID());
    const claimed = await this.source.transaction(async (manager) => {
      const claim = await this.repository.claimNext(manager);
      if (claim?.operation === 'submit')
        await this.event(
          manager,
          'customer.kyc_submission_started',
          claim.row,
          context,
        );
      return claim;
    });
    if (!claimed) return;
    const { row, operation } = claimed;
    let changes: Partial<CustomerKycCheckEntity> = { leaseUntil: null };
    let action: KycAction | null = null;
    let submissionStarted = false;
    try {
      if (operation === 'recover')
        throw new KycError('kyc_submission_uncertain');
      if (operation === 'submit') {
        if (!(await this.repository.isCurrent(row)))
          throw new KycError('kyc_version_conflict');
        const file = await this.documents.requireFile(
          row.customerId,
          row.documentFileId,
        );
        const bytes = await this.storage.load(
          file.storageKey,
          file.sha256,
          true,
        );
        const snapshot = this.privacy.decrypt<KycSnapshot>(
          row.encryptedSnapshot,
          `kyc-input:${row.customerKycCheckId}`,
        );
        submissionStarted = true;
        const providerId = await this.provider.submit(
          row.customerKycCheckId,
          snapshot,
          bytes,
          (value) => this.recordExchange(row, value, context),
        );
        changes = {
          ...changes,
          state: 'processing',
          providerDocumentId: providerId,
          failureCode: null,
          nextAttemptAt: new Date(
            Date.now() + this.config.pollIntervalSeconds * 1000,
          ),
        };
        action = 'customer.kyc_submitted';
      } else {
        if (
          Date.now() - row.createdAt.getTime() >
          this.config.processingTimeoutSeconds * 1000
        )
          throw new KycError('kyc_processing_timeout');
        const result = await this.provider.result(
          row.providerDocumentId!,
          (value) => this.recordExchange(row, value, context),
        );
        if (result === null)
          changes = {
            ...changes,
            nextAttemptAt: new Date(
              Date.now() + this.config.pollIntervalSeconds * 1000,
            ),
          };
        else {
          const snapshot = this.privacy.decrypt<KycSnapshot>(
            row.encryptedSnapshot,
            `kyc-input:${row.customerKycCheckId}`,
          );
          const report = parseBeorgReport(
            result,
            snapshot,
            row.providerDocumentId!,
          );
          changes = {
            ...changes,
            state: 'completed',
            failureCode: null,
            completedAt: new Date(),
            summary: { checks: report.checks, comparisons: report.comparisons },
            encryptedReport: this.privacy.encrypt(
              report,
              `kyc-report:${row.customerKycCheckId}`,
            ),
          };
          action = 'customer.kyc_completed';
        }
      }
    } catch (error) {
      // A local journal failure after sending cannot prove provider rejection.
      // Keep the attempt blocked rather than permitting another paid submission.
      if (!(error instanceof KycError) && !submissionStarted) throw error;
      const code =
        error instanceof KycError ? error.code : 'kyc_submission_uncertain';
      if (operation === 'poll' && code === 'kyc_provider_unavailable')
        changes = {
          ...changes,
          failureCode: code,
          nextAttemptAt: new Date(
            Date.now() + this.config.pollIntervalSeconds * 1000,
          ),
        };
      else {
        const uncertain = code === 'kyc_submission_uncertain';
        changes = {
          ...changes,
          state: uncertain ? 'uncertain' : 'failed',
          failureCode: code,
          completedAt: uncertain ? null : new Date(),
        };
        action = 'customer.kyc_failed';
      }
    }
    await this.source.transaction(async (manager) => {
      const current = await this.repository.require(
        row.customerId,
        row.customerKycCheckId,
        manager,
        true,
      );
      if (
        current.state !== row.state ||
        current.leaseUntil?.getTime() !== row.leaseUntil?.getTime()
      )
        return;
      const updated = await this.repository.update(manager, current, changes);
      if (action) await this.event(manager, action, updated, context);
    });
  }
}
