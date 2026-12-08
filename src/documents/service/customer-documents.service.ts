import { customerFieldChanges } from '../../customers/audit/customer-audit.definitions.js';
import { DocumentError } from '../documents.errors.js';
import { CustomerError } from '../../customers/customers.errors.js';
import { Injectable } from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import type {
  AuditContext,
  UserAuditContext,
} from '../../audit/audit.types.js';
import type { AuthPrincipal } from '../../auth/auth.types.js';
import { CapabilityCheckerService } from '../../authorization/service/capability-checker.service.js';
import { CustomerPolicy } from '../../authorization/policy/customer.policy.js';
import { Capability } from '../../authorization/capability.js';
import { CustomerRepository } from '../../customers/repository/customer.repository.js';
import {
  CustomersService,
  publicDto,
} from '../../customers/service/customers.service.js';
import { CustomerPrivacyService } from '../../customers/service/customer-privacy.service.js';
import { CustomerConsentEntity } from '../../customers/entity/customer-consent.entity.js';
import { DocumentFileEntity } from '../entity/document-file.entity.js';
import { DocumentRepository } from '../repository/document.repository.js';
import { DocumentStorageService } from './document-storage.service.js';
import { documentMime, safeFilename } from '../document-format.js';
import {
  CONSENT_TEMPLATE,
  renderConsent,
  type ConsentSnapshot,
  type ContractConsentSnapshot,
  type LegacyConsentSnapshot,
} from '../consent-template.js';
import {
  CustomerConsentResponseDto,
  DocumentFileResponseDto,
} from '../../customers/dto/customer-response.dto.js';
import type { CustomerIdentityInputDto } from '../../customers/dto/customer-input.dto.js';
import type {
  UploadCustomerDocumentDto,
  UploadedCustomerFile,
} from '../dto/document-input.dto.js';
import { AuditWriter } from '../../audit/service/audit-writer.service.js';

@Injectable()
export class CustomerDocumentsService {
  constructor(
    private readonly customers: CustomersService,
    private readonly source: DataSource,
    private readonly customerRepository: CustomerRepository,
    private readonly repository: DocumentRepository,
    private readonly storage: DocumentStorageService,
    private readonly privacy: CustomerPrivacyService,
    private readonly capabilities: CapabilityCheckerService,
    private readonly audit: AuditWriter,
    private readonly customerPolicy: CustomerPolicy,
  ) {}

  private pii(principal: AuthPrincipal, kind: string, write = false): void {
    if (kind === 'ownership') {
      const allowed = write
        ? this.customerPolicy.ownershipWrite(principal)
        : this.customerPolicy.ownershipReveal(principal);
      if (!allowed) throw new DocumentError('document_pii_forbidden');
      return;
    }
    if (
      ['identity', 'consent', 'authority'].includes(kind) &&
      !this.capabilities.allows(
        principal,
        write ? Capability.CustomerPiiWrite : Capability.CustomerPiiRead,
      )
    )
      throw new DocumentError('document_pii_forbidden');
  }

  async upload(
    id: number,
    input: UploadCustomerDocumentDto,
    file: UploadedCustomerFile | undefined,
    context: UserAuditContext,
    principal: AuthPrincipal,
  ): Promise<DocumentFileResponseDto> {
    if (!file) throw new DocumentError('document_required');
    this.pii(principal, input.kind, true);
    const customer = await this.customerRepository.requireCustomer(id);
    if (
      input.kind === 'ownership' &&
      (customer.customerType !== 'company' || input.representativeId)
    )
      throw new DocumentError('document_ownership_context_invalid');
    const persons = await this.customerRepository.persons(id);
    const person = input.representativeId
      ? await this.customerRepository.requirePerson(id, input.representativeId)
      : customer.customerType === 'company'
        ? null
        : persons[0]!;
    if (['consent', 'identity', 'authority'].includes(input.kind) && !person)
      throw new CustomerError('customer_representative_required');
    if (
      input.kind === 'charter' &&
      (customer.customerType !== 'company' || input.representativeId)
    )
      throw new DocumentError('document_charter_context_invalid');
    if (input.kind === 'authority' && customer.customerType !== 'company')
      throw new DocumentError('document_authority_context_invalid');
    const name = safeFilename(file.originalname),
      mime = documentMime(file.buffer, input.kind, name),
      key = randomUUID(),
      sha256 = createHash('sha256').update(file.buffer).digest('hex');
    await this.storage.stage(key, file.buffer);
    const record = await this.source.transaction(async (manager) => {
      await this.customerRepository.requireCustomer(id, manager, true);
      if (person)
        await this.customerRepository.requirePerson(
          id,
          person.customerPersonId,
          manager,
        );
      const row = await manager.save(
        DocumentFileEntity,
        manager.create(DocumentFileEntity, {
          customerId: id,
          customerPersonId: person?.customerPersonId ?? null,
          kind: input.kind,
          originalName: name,
          storageKey: key,
          mimeType: mime,
          sizeBytes: file.buffer.length,
          sha256,
          state: 'pending_storage',
          storageError: null,
          createdBy: context.userId,
        }),
      );
      await this.customers.append(
        manager,
        id,
        'customer.document_uploaded',
        { fileId: row.documentFileId },
        context,
        row.kind === 'ownership'
          ? undefined
          : customerFieldChanges(
              {},
              { originalName: row.originalName, kind: row.kind },
              ['originalName', 'kind'],
            ),
      );
      return row;
    });
    return this.finalize(id, record.documentFileId, context);
  }

  async finalizeForUser(
    id: number,
    fileId: string,
    context: UserAuditContext,
    principal: AuthPrincipal,
  ): Promise<DocumentFileResponseDto> {
    const record = await this.repository.requireFile(id, fileId);
    if (record.kind === 'ownership') this.pii(principal, record.kind, true);
    return this.finalize(id, fileId, context);
  }

  async finalize(
    id: number,
    fileId: string,
    context: AuditContext,
  ): Promise<DocumentFileResponseDto> {
    await this.customerRepository.requireCustomer(id);
    const record = await this.repository.requireFile(id, fileId);
    if (record.state !== 'pending_storage')
      return publicDto(DocumentFileResponseDto, record);
    const bytes = await this.storage.load(record.storageKey, record.sha256);
    documentMime(bytes, record.kind, record.originalName);
    await this.storage.finalize(record.storageKey);
    return this.source.transaction(async (manager) => {
      await this.customerRepository.requireCustomer(id, manager, true);
      const current = await this.repository.requireFile(id, fileId, manager);
      if (current.state === 'pending_storage') {
        current.state = 'available';
        current.storageError = null;
        await manager.save(current);
        await this.audit.append(
          {
            action: 'customer.document_stored',
            payloadVersion: 1,
            resourceId: String(id),
            details: { fileId },
          },
          context,
          manager,
        );
      }
      return publicDto(DocumentFileResponseDto, current);
    });
  }

  async download(
    id: number,
    fileId: string,
    context: UserAuditContext,
    principal: AuthPrincipal,
  ): Promise<{ bytes: Buffer; name: string; mime: string }> {
    return this.source.transaction(async (manager) => {
      await this.customerRepository.requireCustomer(id, manager, true);
      const file = await this.repository.requireFile(id, fileId, manager);
      this.pii(principal, file.kind);
      if (file.customerPersonId)
        await this.customerRepository.requirePerson(
          id,
          file.customerPersonId,
          manager,
        );
      if (file.state !== 'available')
        throw new DocumentError('document_not_available');
      const bytes = await this.storage.load(file.storageKey, file.sha256, true);
      await this.customers.append(
        manager,
        id,
        'customer.document_downloaded',
        { fileId },
        context,
      );
      return { bytes, name: file.originalName, mime: file.mimeType };
    });
  }

  async generateConsent(
    id: number,
    personId: number | undefined,
    context: UserAuditContext,
  ): Promise<CustomerConsentResponseDto> {
    return this.source.transaction(async (manager) => {
      const customer = await this.customerRepository.requireCustomer(
          id,
          manager,
          true,
        ),
        persons = await this.customerRepository.persons(id, manager);
      const person = personId
        ? await this.customerRepository.requirePerson(id, personId, manager)
        : customer.customerType === 'company'
          ? null
          : persons[0]!;
      if (!person) throw new CustomerError('customer_representative_required');
      const document = await this.customerRepository.currentIdentity(
        id,
        person.customerPersonId,
        manager,
      );
      if (!document)
        throw new DocumentError(
          'consent_data_incomplete',
          ['identityDocument'].map((field) => ({
            field,
            code: 'required' as const,
          })),
        );
      const identity = this.privacy.decrypt<
        Omit<CustomerIdentityInputDto, 'version'>
      >(document.encryptedDetails, `identity:${id}:${person.customerPersonId}`);
      const required = [
        'birthDate',
        'citizenship',
        'address',
        'documentTypeId',
        'number',
        'issuedAt',
        'issuedBy',
        'issuingCountry',
      ] as const;
      const fields = required.filter((field) => !identity[field]);
      if (fields.length) throw new DocumentError('consent_data_incomplete');
      const consentId = await this.repository.reserveConsentId(manager);
      const snapshot: ConsentSnapshot = {
        personName: [person.lastName, person.firstName, person.middleName].join(
          ' ',
        ),
        companyName: customer.companyName,
        customerType: customer.customerType,
        customerInn: customer.inn,
        email: customer.email,
        phone: customer.phone,
        position: person.position,
        authority: person.authority,
        generatedYear: Number(
          new Intl.DateTimeFormat('en', {
            timeZone: 'Europe/Moscow',
            year: 'numeric',
          }).format(new Date()),
        ),
        identity,
      };
      const consent = await manager.save(
        CustomerConsentEntity,
        manager.create(CustomerConsentEntity, {
          customerConsentId: consentId,
          customerId: id,
          customerPersonId: person.customerPersonId,
          customerIdentityDocumentId: document.customerIdentityDocumentId,
          templateVersion: CONSENT_TEMPLATE.version,
          templateHash: CONSENT_TEMPLATE.hash,
          placeholder: CONSENT_TEMPLATE.placeholder,
          encryptedSnapshot: this.privacy.encrypt(
            snapshot,
            `consent:${id}:${consentId}`,
          ),
          state: 'generated',
          signedFileId: null,
          createdBy: context.userId,
        }),
      );
      await this.customers.append(
        manager,
        id,
        'customer.consent_generated',
        { consentId },
        context,
      );
      return publicDto(CustomerConsentResponseDto, consent);
    });
  }

  async consentPreview(
    id: number,
    consentId: string,
    context: UserAuditContext,
  ): Promise<string> {
    return this.source.transaction(async (manager) => {
      await this.customerRepository.requireCustomer(id, manager, true);
      const consent = await this.repository.requireConsent(
        id,
        consentId,
        manager,
      );
      await this.customerRepository.requirePerson(
        id,
        consent.customerPersonId,
        manager,
      );
      const snapshot = this.privacy.decrypt<
        ConsentSnapshot | ContractConsentSnapshot | LegacyConsentSnapshot
      >(consent.encryptedSnapshot, `consent:${id}:${consentId}`);
      await this.customers.append(
        manager,
        id,
        'customer.consent_viewed',
        { consentId },
        context,
      );
      return renderConsent(consent.templateVersion, snapshot);
    });
  }

  async attachSigned(
    id: number,
    consentId: string,
    fileId: string,
    context: UserAuditContext,
  ): Promise<CustomerConsentResponseDto> {
    return this.source.transaction(async (manager) => {
      await this.customerRepository.requireCustomer(id, manager, true);
      const consent = await this.repository.requireConsent(
          id,
          consentId,
          manager,
        ),
        file = await this.repository.requireFile(id, fileId, manager);
      await this.customerRepository.requirePerson(
        id,
        consent.customerPersonId,
        manager,
      );
      if (
        file.kind !== 'consent' ||
        file.state !== 'available' ||
        file.customerPersonId !== consent.customerPersonId ||
        !['application/pdf', 'image/jpeg', 'image/png'].includes(file.mimeType)
      )
        throw new DocumentError('consent_attachment_invalid');
      if (
        consent.state === 'signed_uploaded' &&
        consent.signedFileId === fileId
      )
        return publicDto(CustomerConsentResponseDto, consent);
      if (consent.state !== 'generated')
        throw new DocumentError('consent_already_attached');
      consent.signedFileId = fileId;
      consent.state = 'signed_uploaded';
      await manager.save(consent);
      await this.customers.append(
        manager,
        id,
        'customer.consent_signed_file_added',
        { consentId, fileId },
        context,
      );
      return publicDto(CustomerConsentResponseDto, consent);
    });
  }
}
