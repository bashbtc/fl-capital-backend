import { Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { isUUID } from 'class-validator';
import { DataSource, type EntityManager } from 'typeorm';
import { CustomerRepository } from '../../customers/repository/customer.repository.js';
import { CustomerPrivacyService } from '../../customers/service/customer-privacy.service.js';
import { CustomerEntity } from '../../customers/entity/customer.entity.js';
import { DocumentRepository } from '../../documents/repository/document.repository.js';
import { AuditWriter } from '../../audit/service/audit-writer.service.js';
import type { UserAuditContext } from '../../audit/audit.types.js';
import { InvestorRepository } from '../repository/investor.repository.js';
import { CustomerInvestorTestEntity } from '../entity/customer-investor-test.entity.js';
import { CustomerInvestorDocumentEntity } from '../entity/customer-investor-document.entity.js';
import { CustomerInvestorAttachmentEntity } from '../entity/customer-investor-attachment.entity.js';
import { InvestorError } from '../investors.errors.js';
import {
  INVESTOR_TEMPLATE_VERSION,
  QUESTIONNAIRE_HASH,
  selectInvestorQuestions,
  calendarTurnover,
  assertInvestorDate,
  investorRequestHash,
} from '../investor-rules.js';
import {
  renderInvestorForm,
  INVESTOR_FORM_HASH,
} from '../investor-templates.js';
import type { InvestorSnapshot } from '../investors.types.js';
import type {
  InvestorAction,
  InvestorAuditDetails,
} from '../investor-audit.definitions.js';
import type {
  CreateInvestorTestDto,
  CompleteInvestorTestDto,
  ChangeInvestorQualificationDto,
  GenerateInvestorDocumentDto,
  AttachInvestorScanDto,
  InvestorSummaryDto,
  InvestorTestDto,
  InvestorTestDetailDto,
  InvestorDocumentDto,
  ListInvestorTestsDto,
  InvestorTestPageDto,
} from '../dto/investor.dto.js';
@Injectable()
export class InvestorsService {
  constructor(
    private readonly source: DataSource,
    private readonly repository: InvestorRepository,
    private readonly customers: CustomerRepository,
    private readonly documents: DocumentRepository,
    private readonly privacy: CustomerPrivacyService,
    private readonly audit: AuditWriter,
  ) {}
  private applicable(customer: CustomerEntity): void {
    if (customer.customerType === 'company')
      throw new InvestorError('investor_not_applicable');
  }
  private version(expected: number, actual: number): void {
    if (expected !== actual)
      throw new InvestorError('investor_version_conflict');
  }
  private draft(row: CustomerInvestorTestEntity): void {
    if (row.state !== 'draft')
      throw new InvestorError('investor_state_conflict');
  }
  private snapshot(row: CustomerInvestorTestEntity): InvestorSnapshot {
    return this.privacy.decrypt<InvestorSnapshot>(
      row.encryptedSnapshot,
      `investor-test:${row.customerId}:${row.customerInvestorTestId}`,
    );
  }
  private event(
    action: InvestorAction,
    row: CustomerInvestorTestEntity,
    context: UserAuditContext,
    manager: EntityManager,
    extra: Partial<InvestorAuditDetails> = {},
  ) {
    return this.audit.append(
      {
        action,
        payloadVersion: 1,
        resourceId: String(row.customerId),
        details: {
          attemptId: row.customerInvestorTestId,
          documentId: null,
          fileId: null,
          from: null,
          to: null,
          qualifiedOn: null,
          previousQualifiedOn: null,
          ...extra,
        },
      },
      context,
      manager,
    );
  }
  async summary(id: number): Promise<InvestorSummaryDto> {
    const c = await this.customers.requireCustomer(id);
    return {
      applicable: c.customerType !== 'company',
      isQualified: c.investorIsQualified,
      qualifiedOn: c.investorQualifiedOn,
      assignedBy: c.investorAssignedBy
        ? await this.repository.historicalAuthor(c.investorAssignedBy)
        : null,
      assignedAt: c.investorAssignedAt?.toISOString() ?? null,
      sourceAttemptId: c.investorSourceAttemptId,
      investorVersion: c.investorVersion,
      turnover: calendarTurnover(),
    };
  }
  private async testDto(
    row: CustomerInvestorTestEntity,
    manager?: EntityManager,
  ): Promise<InvestorTestDto> {
    return {
      attemptId: row.customerInvestorTestId,
      attemptNumber: row.attemptNumber,
      state: row.state,
      version: row.version,
      createdAt: row.createdAt.toISOString(),
      createdBy: await this.repository.historicalAuthor(row.createdBy, manager),
      decisionIsQualified: row.decisionIsQualified,
      qualifiedOn: row.qualifiedOn,
      decidedBy: row.decidedBy
        ? await this.repository.historicalAuthor(row.decidedBy, manager)
        : null,
      decidedAt: row.decidedAt?.toISOString() ?? null,
    };
  }
  private documentDto(
    row: CustomerInvestorDocumentEntity,
  ): InvestorDocumentDto {
    return {
      documentId: row.customerInvestorDocumentId,
      kind: row.kind,
      documentNumber: row.documentNumber,
      templateVersion: row.templateVersion,
      createdAt: row.createdAt.toISOString(),
    };
  }
  async list(
    id: number,
    query: ListInvestorTestsDto,
  ): Promise<InvestorTestPageDto> {
    this.applicable(await this.customers.requireCustomer(id));
    let cursor: { at: string; id: string } | undefined;
    if (query.cursor) {
      try {
        const parsed: unknown = JSON.parse(
          Buffer.from(query.cursor, 'base64url').toString('utf8'),
        );
        if (
          !parsed ||
          typeof parsed !== 'object' ||
          !('at' in parsed) ||
          !('id' in parsed) ||
          typeof parsed.at !== 'string' ||
          typeof parsed.id !== 'string' ||
          !isUUID(parsed.id) ||
          !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/u.test(parsed.at) ||
          !Number.isFinite(Date.parse(parsed.at)) ||
          new Date(parsed.at).toISOString() !== parsed.at ||
          Number(parsed.at.slice(0, 4)) < 1
        )
          throw new Error();
        cursor = { at: parsed.at, id: parsed.id };
      } catch {
        throw new InvestorError('investor_cursor_invalid');
      }
    }
    const rows = await this.repository.listTests(id, query.limit, cursor),
      items = rows.slice(0, query.limit),
      last = items.at(-1);
    return {
      items: await Promise.all(items.map((row) => this.testDto(row))),
      nextCursor:
        rows.length > query.limit && last
          ? Buffer.from(
              JSON.stringify({
                at: last.createdAt.toISOString(),
                id: last.customerInvestorTestId,
              }),
            ).toString('base64url')
          : null,
    };
  }
  async detail(
    id: number,
    attemptId: string,
    manager = this.source.manager,
  ): Promise<InvestorTestDetailDto> {
    const customer = await this.customers.requireCustomer(id, manager);
    this.applicable(customer);
    const row = await this.repository.requireTest(id, attemptId, manager),
      person = await this.customers.requirePerson(
        id,
        row.customerPersonId,
        manager,
      ),
      snapshot = this.snapshot(row);
    return Object.assign(await this.testDto(row, manager), {
      documents: (await this.repository.documents(attemptId, manager)).map(
        (doc) => this.documentDto(doc),
      ),
      attachments: await Promise.all(
        (await this.repository.attachments(attemptId, manager)).map(
          async (link) => ({
            attachmentId: link.customerInvestorAttachmentId,
            fileId: link.documentFileId,
            fileName:
              (await this.repository.fileMetadata(link.documentFileId, manager))
                ?.originalName ?? null,
            role: link.role,
            documentId: link.customerInvestorDocumentId,
            createdAt: link.createdAt.toISOString(),
          }),
        ),
      ),
      customerDataChanged:
        customer.version !== snapshot.customerVersion ||
        person.version !== snapshot.personVersion,
    });
  }
  async create(
    id: number,
    input: CreateInvestorTestDto,
    context: UserAuditContext,
  ): Promise<InvestorTestDetailDto> {
    return this.source.transaction(async (manager) => {
      const c = await this.customers.requireCustomer(id, manager, true);
      this.applicable(c);
      const requestHash = investorRequestHash({
          requestId: input.requestId,
          actor: context.userId,
        }),
        previous = await this.repository.creationRequest(
          id,
          input.requestId,
          manager,
        );
      if (previous) {
        if (previous.creationRequestHash !== requestHash)
          throw new InvestorError('investor_request_conflict');
        return this.detail(id, previous.customerInvestorTestId, manager);
      }
      const person = (await this.customers.persons(id, manager)).find(
        (p) => p.personRole === 'individual',
      );
      if (!person)
        throw new InvestorError('investor_data_incomplete', [
          { field: 'person', code: 'required' },
        ]);
      const identity = await this.customers.currentIdentity(
        id,
        person.customerPersonId,
        manager,
      );
      if (!identity)
        throw new InvestorError('investor_data_incomplete', [
          { field: 'identityDocument', code: 'required' },
        ]);
      const fields = this.privacy.decrypt<InvestorSnapshot['identity']>(
        identity.encryptedDetails,
        `identity:${id}:${person.customerPersonId}`,
      );
      const required = [
        'birthDate',
        'citizenship',
        'address',
        'number',
        'issuedAt',
        'issuedBy',
        'issuingCountry',
      ] as const;
      const missing = required.filter((key) => !fields[key]);
      if (missing.length)
        throw new InvestorError(
          'investor_data_incomplete',
          missing.map((field) => ({ field, code: 'required' as const })),
        );
      const attemptId = await this.repository.reserveId(manager),
        actor = await this.repository.historicalAuthor(context.userId, manager);
      const snapshot: InvestorSnapshot = {
        version: 1,
        customerId: id,
        customerVersion: c.version,
        personVersion: person.version,
        personId: person.customerPersonId,
        identityId: identity.customerIdentityDocumentId,
        fullName: [person.lastName, person.firstName, person.middleName].join(
          ' ',
        ),
        inn: c.inn,
        phone: c.phone,
        email: c.email,
        identity: {
          birthDate: fields.birthDate,
          citizenship: fields.citizenship,
          address: fields.address,
          number: fields.number,
          issuedAt: fields.issuedAt,
          issuedBy: fields.issuedBy,
          issuingCountry: fields.issuingCountry,
          ...(fields.series ? { series: fields.series } : {}),
        },
        employeeName: actor.fullName,
        generatedAt: new Date().toISOString(),
        questions: selectInvestorQuestions(),
        wasQualified: c.investorIsQualified === true,
        qualificationDate: c.investorQualifiedOn,
      };
      const row = await manager.save(
        CustomerInvestorTestEntity,
        manager.create(CustomerInvestorTestEntity, {
          customerInvestorTestId: attemptId,
          customerId: id,
          customerPersonId: person.customerPersonId,
          customerIdentityDocumentId: identity.customerIdentityDocumentId,
          attemptNumber: await this.repository.reserveAttemptNumber(c, manager),
          creationRequestId: input.requestId,
          creationRequestHash: requestHash,
          questionnaireVersion: INVESTOR_TEMPLATE_VERSION,
          questionnaireHash: QUESTIONNAIRE_HASH,
          encryptedSnapshot: this.privacy.encrypt(
            snapshot,
            `investor-test:${id}:${attemptId}`,
          ),
          state: 'draft',
          createdBy: context.userId,
        }),
      );
      await this.event('customer.investor_test_created', row, context, manager);
      return this.detail(id, attemptId, manager);
    });
  }
  async generate(
    id: number,
    attemptId: string,
    input: GenerateInvestorDocumentDto,
    context: UserAuditContext,
  ): Promise<InvestorDocumentDto> {
    return this.source.transaction(async (manager) => {
      this.applicable(await this.customers.requireCustomer(id, manager, true));
      const row = await this.repository.requireTest(
        id,
        attemptId,
        manager,
        true,
      );
      const previous = await this.repository.documentForKind(
        attemptId,
        input.kind,
        manager,
      );
      if (previous) return this.documentDto(previous);
      if (row.state === 'cancelled')
        throw new InvestorError('investor_state_conflict');
      const documentId = await this.repository.reserveId(manager),
        documentNumber = `INV-${id}-${row.attemptNumber}-${input.kind}`,
        snapshot = this.snapshot(row),
        generatedAt = new Date(),
        html = renderInvestorForm(
          input.kind,
          snapshot,
          generatedAt.toISOString(),
        );
      const doc = await manager.save(
        CustomerInvestorDocumentEntity,
        manager.create(CustomerInvestorDocumentEntity, {
          customerInvestorDocumentId: documentId,
          customerId: id,
          customerPersonId: row.customerPersonId,
          customerInvestorTestId: attemptId,
          kind: input.kind,
          documentNumber,
          templateVersion: INVESTOR_TEMPLATE_VERSION,
          templateHash: INVESTOR_FORM_HASH,
          payloadVersion: 1,
          encryptedPayload: this.privacy.encrypt(
            {
              version: 1,
              snapshot,
              generatedAt: generatedAt.toISOString(),
              html,
            },
            `investor-document:${id}:${documentId}`,
          ),
          contentSha256: createHash('sha256').update(html).digest('hex'),
          createdBy: context.userId,
          createdAt: generatedAt,
        }),
      );
      await this.event(
        'customer.investor_document_generated',
        row,
        context,
        manager,
        { documentId },
      );
      return this.documentDto(doc);
    });
  }
  async preview(
    id: number,
    documentId: string,
    context: UserAuditContext,
  ): Promise<string> {
    return this.source.transaction(async (manager) => {
      this.applicable(await this.customers.requireCustomer(id, manager));
      const doc = await this.repository.requireDocument(
          id,
          documentId,
          manager,
        ),
        row = await this.repository.requireTest(
          id,
          doc.customerInvestorTestId,
          manager,
        );
      await this.customers.requirePerson(id, row.customerPersonId, manager);
      const payload = this.privacy.decrypt<{ version: number; html: string }>(
        doc.encryptedPayload,
        `investor-document:${id}:${documentId}`,
      );
      if (
        payload.version !== 1 ||
        createHash('sha256').update(payload.html).digest('hex') !==
          doc.contentSha256
      )
        throw new Error('Investor artifact integrity failure');
      await this.event(
        'customer.investor_document_viewed',
        row,
        context,
        manager,
        { documentId },
      );
      return payload.html;
    });
  }
  async attach(
    id: number,
    attemptId: string,
    input: AttachInvestorScanDto,
    context: UserAuditContext,
  ): Promise<InvestorTestDetailDto> {
    return this.source.transaction(async (manager) => {
      this.applicable(await this.customers.requireCustomer(id, manager, true));
      const row = await this.repository.requireTest(
        id,
        attemptId,
        manager,
        true,
      );
      this.draft(row);
      const previous = (
        await this.repository.attachments(attemptId, manager)
      ).find(
        (link) =>
          link.documentFileId === input.fileId && link.role === input.role,
      );
      if (previous) {
        if (previous.customerInvestorDocumentId !== (input.documentId ?? null))
          throw new InvestorError('investor_request_conflict');
        return this.detail(id, attemptId, manager);
      }
      this.version(input.attemptVersion, row.version);
      const file = await this.documents.requireFile(id, input.fileId, manager);
      if (
        file.customerPersonId !== row.customerPersonId ||
        file.state !== 'available' ||
        file.kind !== 'other' ||
        !['application/pdf', 'image/jpeg', 'image/png'].includes(file.mimeType)
      )
        throw new InvestorError('investor_attachment_invalid');
      if (input.documentId) {
        const doc = await this.repository.requireDocument(
          id,
          input.documentId,
          manager,
        );
        if (doc.customerInvestorTestId !== attemptId)
          throw new InvestorError('investor_attachment_invalid');
      }
      await manager.save(
        CustomerInvestorAttachmentEntity,
        manager.create(CustomerInvestorAttachmentEntity, {
          customerId: id,
          customerPersonId: row.customerPersonId,
          customerInvestorTestId: attemptId,
          documentFileId: input.fileId,
          role: input.role,
          customerInvestorDocumentId: input.documentId ?? null,
          createdBy: context.userId,
        }),
      );
      row.version++;
      await manager.save(row);
      await this.event(
        'customer.investor_scan_attached',
        row,
        context,
        manager,
        { fileId: input.fileId, documentId: input.documentId ?? null },
      );
      return this.detail(id, attemptId, manager);
    });
  }
  async unlink(
    id: number,
    attemptId: string,
    attachmentId: string,
    version: number,
    context: UserAuditContext,
  ): Promise<InvestorTestDetailDto> {
    return this.source.transaction(async (manager) => {
      this.applicable(await this.customers.requireCustomer(id, manager, true));
      const row = await this.repository.requireTest(
        id,
        attemptId,
        manager,
        true,
      );
      this.draft(row);
      this.version(version, row.version);
      const link = await this.repository.requireAttachment(
        id,
        attemptId,
        attachmentId,
        manager,
      );
      await this.repository.softUnlink(attachmentId, manager);
      row.version++;
      await manager.save(row);
      await this.event(
        'customer.investor_scan_unlinked',
        row,
        context,
        manager,
        { fileId: link.documentFileId },
      );
      return this.detail(id, attemptId, manager);
    });
  }
  async complete(
    id: number,
    attemptId: string,
    input: CompleteInvestorTestDto,
    context: UserAuditContext,
  ): Promise<InvestorTestDetailDto> {
    const qualifiedOn = assertInvestorDate(
        input.isQualified,
        input.qualifiedOn,
      ),
      hash = investorRequestHash({
        actor: context.userId,
        requestId: input.requestId,
        attemptVersion: input.attemptVersion,
        investorVersion: input.investorVersion,
        isQualified: input.isQualified,
        qualifiedOn,
      });
    return this.source.transaction(async (manager) => {
      const c = await this.customers.requireCustomer(id, manager, true);
      this.applicable(c);
      const row = await this.repository.requireTest(
        id,
        attemptId,
        manager,
        true,
      );
      if (row.completionRequestId === input.requestId) {
        if (row.completionRequestHash !== hash)
          throw new InvestorError('investor_request_conflict');
        return this.detail(id, attemptId, manager);
      }
      this.draft(row);
      this.version(input.attemptVersion, row.version);
      this.version(input.investorVersion, c.investorVersion);
      if (
        !(await this.repository.availableScans(
          attemptId,
          id,
          row.customerPersonId,
          manager,
        ))
      )
        throw new InvestorError('investor_scan_required');
      const at = new Date();
      row.state = 'completed';
      row.decisionIsQualified = input.isQualified;
      row.qualifiedOn = qualifiedOn;
      row.decidedBy = context.userId;
      row.decidedAt = at;
      row.completionRequestId = input.requestId;
      row.completionRequestHash = hash;
      row.version++;
      await manager.save(row);
      await this.repository.assignStatus(
        c,
        attemptId,
        input.isQualified,
        qualifiedOn,
        context.userId,
        at,
        manager,
      );
      const details = {
        from: c.investorIsQualified,
        to: input.isQualified,
        qualifiedOn,
        previousQualifiedOn: c.investorQualifiedOn,
      };
      await this.event(
        'customer.investor_test_completed',
        row,
        context,
        manager,
        details,
      );
      await this.event(
        'customer.investor_status_changed',
        row,
        context,
        manager,
        details,
      );
      return this.detail(id, attemptId, manager);
    });
  }
  async change(
    id: number,
    input: ChangeInvestorQualificationDto,
    context: UserAuditContext,
  ): Promise<InvestorSummaryDto> {
    const qualifiedOn = assertInvestorDate(
      input.isQualified,
      input.qualifiedOn,
    );
    await this.source.transaction(async (manager) => {
      const c = await this.customers.requireCustomer(id, manager, true);
      this.applicable(c);
      this.version(input.investorVersion, c.investorVersion);
      const row = await this.repository.requireTest(
        id,
        input.sourceAttemptId,
        manager,
        true,
      );
      if (row.state !== 'completed')
        throw new InvestorError('investor_state_conflict');
      if (
        !(await this.repository.availableScans(
          row.customerInvestorTestId,
          id,
          row.customerPersonId,
          manager,
        ))
      )
        throw new InvestorError('investor_scan_required');
      await this.repository.assignStatus(
        c,
        row.customerInvestorTestId,
        input.isQualified,
        qualifiedOn,
        context.userId,
        new Date(),
        manager,
      );
      await this.event(
        'customer.investor_status_changed',
        row,
        context,
        manager,
        {
          from: c.investorIsQualified,
          to: input.isQualified,
          qualifiedOn,
          previousQualifiedOn: c.investorQualifiedOn,
        },
      );
    });
    return this.summary(id);
  }
  async cancel(
    id: number,
    attemptId: string,
    version: number,
    context: UserAuditContext,
  ): Promise<InvestorTestDetailDto> {
    return this.source.transaction(async (manager) => {
      this.applicable(await this.customers.requireCustomer(id, manager, true));
      const row = await this.repository.requireTest(
        id,
        attemptId,
        manager,
        true,
      );
      if (row.state === 'cancelled') return this.detail(id, attemptId, manager);
      this.draft(row);
      this.version(version, row.version);
      row.state = 'cancelled';
      row.version++;
      await manager.save(row);
      await this.event(
        'customer.investor_test_cancelled',
        row,
        context,
        manager,
      );
      return this.detail(id, attemptId, manager);
    });
  }
}
