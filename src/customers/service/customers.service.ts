import {
  assertIdentityDates,
  assertIdentityFormat,
  CUSTOMER_DOCUMENT_FORMATS,
} from '../customer-rules.js';
import { CustomerCountryResponseDto } from '../dto/customer-response.dto.js';
import { CustomerHistoryService } from './customer-history.service.js';
import {
  customerFieldChanges,
  type CustomerFieldChange,
} from '../audit/customer-audit.definitions.js';
import { requestValidationError } from '../../errors/application-error.js';
import { CustomerError } from '../customers.errors.js';
import { CustomerWalletVerificationEntity } from '../entity/customer-wallet-verification.entity.js';
import { Injectable } from '@nestjs/common';
import { plainToInstance, type ClassConstructor } from 'class-transformer';
import { validate } from 'class-validator';
import { DataSource, type EntityManager } from 'typeorm';
import type { UserAuditContext } from '../../audit/audit.types.js';
import { CONSENT_TEMPLATE } from '../../documents/consent-template.js';
import {
  decodeActivityCursor,
  encodeActivityCursor,
} from '../../users/user-activity.js';
import { CustomerRepository } from '../repository/customer.repository.js';
import { CustomerPrivacyService } from './customer-privacy.service.js';
import {
  assertCustomerShape,
  assertVersion,
  canonicalWallet,
  moscowToday,
} from '../customer-rules.js';
import {
  BANK_FIELDS,
  CUSTOMER_FIELDS,
  IDENTITY_FIELDS,
  PERSON_FIELDS,
  QUESTIONNAIRE_FIELDS,
} from '../customer.types.js';
import type {
  CustomerAuditAction,
  CustomerAuditDetails,
} from '../audit/customer-audit.definitions.js';
import { CustomerEntity } from '../entity/customer.entity.js';
import { CustomerPersonEntity } from '../entity/customer-person.entity.js';
import { CustomerBankAccountEntity } from '../entity/customer-bank-account.entity.js';
import { CustomerQuestionnaireEntity } from '../entity/customer-questionnaire.entity.js';
import { CustomerNoteEntity } from '../entity/customer-note.entity.js';
import { CustomerIdentityDocumentEntity } from '../entity/customer-identity-document.entity.js';
import { IdentityDocumentTypeEntity } from '../entity/identity-document-type.entity.js';
import { CustomerReviewEntity } from '../entity/customer-review.entity.js';
import { CustomerWalletEntity } from '../entity/customer-wallet.entity.js';
import {
  CreateCustomerDto,
  type UpdateCustomerDto,
  type ListCustomersDto,
  type RepresentativeInputDto,
  type UpdateRepresentativeDto,
  type BankAccountInputDto,
  type UpdateBankAccountDto,
  type CustomerQuestionnaireDto,
  type CustomerIdentityInputDto,
  type CustomerReviewInputDto,
  type CustomerWalletInputDto,
  type CustomerActivityQueryDto,
} from '../dto/customer-input.dto.js';
import {
  CustomerResponseDto,
  CustomerPersonResponseDto,
  CustomerBankAccountResponseDto,
  CustomerQuestionnaireResponseDto,
  CustomerNoteResponseDto,
  CustomerIdentityDocumentResponseDto,
  CustomerReviewResponseDto,
  CustomerWalletResponseDto,
  CustomerWalletVerificationResponseDto,
  CustomerConsentResponseDto,
  DocumentFileResponseDto,
  CustomerDetailResponseDto,
  CustomerDirectoryItemDto,
  CustomerPageResponseDto,
  CustomerActivityPageDto,
  CustomerNotePageResponseDto,
  CustomerReadinessDto,
  CustomerConfigurationResponseDto,
  IdentityDocumentTypeResponseDto,
} from '../dto/customer-response.dto.js';

export function publicDto<T>(type: ClassConstructor<T>, value: object): T {
  return plainToInstance(type, value, { excludeExtraneousValues: true });
}

@Injectable()
export class CustomersService {
  constructor(
    private readonly source: DataSource,
    private readonly repository: CustomerRepository,
    private readonly history: CustomerHistoryService,
    private readonly privacy: CustomerPrivacyService,
  ) {}

  append(
    manager: EntityManager,
    customerId: number,
    action: CustomerAuditAction,
    details: CustomerAuditDetails,
    context: UserAuditContext,
    changes?: readonly CustomerFieldChange[],
  ): Promise<void> {
    return this.history.append(
      manager,
      customerId,
      action,
      details,
      context,
      changes,
    );
  }

  async configuration(): Promise<CustomerConfigurationResponseDto> {
    const { countries, types } =
      await this.repository.configurationReferences();
    return {
      documentFormats: CUSTOMER_DOCUMENT_FORMATS.map((format) => ({
        ...format,
      })),
      countries: countries
        .map((row) => publicDto(CustomerCountryResponseDto, row))
        .sort((a, b) => Number(b.code === 'RU') - Number(a.code === 'RU')),
      identityDocumentTypes: types.map((row) =>
        publicDto(IdentityDocumentTypeResponseDto, row),
      ),
      consentTemplateVersion: CONSENT_TEMPLATE.version,
      consentTemplatePlaceholder: CONSENT_TEMPLATE.placeholder,
    };
  }

  async list(input: ListCustomersDto): Promise<CustomerPageResponseDto> {
    const page = await this.repository.directory(input);
    const details = await this.repository.detailMany(page.items);
    return {
      ...page,
      items: page.items.map((row) => {
        const facts = details.get(row.customerId)!;
        const checks = facts.persons.map((person) =>
          this.evaluateReadiness(facts, person.customerPersonId),
        );
        const kyc = facts.reviews.find((review) => review.kind === 'kyc');
        return Object.assign(publicDto(CustomerDirectoryItemDto, row), {
          statistics: {
            available: false,
            turnoverRub: null,
            operationCount: null,
          },
          ready: checks.some((context) => context.ready),
          hasSignedConsent: facts.consents.some(
            (consent) =>
              consent.state === 'signed_uploaded' &&
              facts.documents.some(
                (file) =>
                  file.documentFileId === consent.signedFileId &&
                  file.state === 'available',
              ),
          ),
          kycState: checks.some((context) =>
            context.checks.some(
              (check) => check.code === 'kyc' && check.passed,
            ),
          )
            ? 'passed'
            : kyc?.state === 'passed'
              ? 'attention'
              : (kyc?.state ?? 'not_started'),
        });
      }),
    };
  }
  async get(id: number): Promise<CustomerDetailResponseDto> {
    const rows = await this.repository.detail(id);
    const individual = rows.persons.find(
      (person) => person.personRole === 'individual',
    );
    return Object.assign(publicDto(CustomerResponseDto, rows.customer), {
      displayName:
        rows.customer.companyName ??
        [individual?.lastName, individual?.firstName, individual?.middleName]
          .filter(Boolean)
          .join(' '),
      persons: rows.persons.map((row) =>
        publicDto(CustomerPersonResponseDto, row),
      ),
      identityDocuments: rows.identityDocuments.map((row) =>
        publicDto(CustomerIdentityDocumentResponseDto, row),
      ),
      reviews: rows.reviews.map((row) =>
        publicDto(CustomerReviewResponseDto, row),
      ),
      bankAccounts: rows.bankAccounts.map((row) =>
        publicDto(CustomerBankAccountResponseDto, row),
      ),
      questionnaire: rows.questionnaire
        ? publicDto(CustomerQuestionnaireResponseDto, rows.questionnaire)
        : null,
      walletVerifications: rows.walletVerifications.map((row) =>
        publicDto(CustomerWalletVerificationResponseDto, row),
      ),
      wallets: rows.wallets.map((row) =>
        publicDto(CustomerWalletResponseDto, row),
      ),
      documents: rows.documents
        .filter((row) => row.kind !== 'ownership')
        .map((row) => publicDto(DocumentFileResponseDto, row)),
      consents: rows.consents.map((row) =>
        publicDto(CustomerConsentResponseDto, row),
      ),
      statistics: { available: false, turnoverRub: null, operationCount: null },
    });
  }

  async create(
    input: CreateCustomerDto,
    context: UserAuditContext,
  ): Promise<CustomerDetailResponseDto> {
    assertCustomerShape(input);
    const id = await this.source.transaction(async (manager) => {
      const customer = await this.repository.saveCustomer(
        manager,
        manager.create(CustomerEntity, {
          ...this.customerValues(input),
          investorIsQualified: input.customerType === 'company' ? null : false,
          createdBy: context.userId,
        }),
      );
      if (input.customerType !== 'company')
        await this.addPerson(
          manager,
          customer.customerId,
          'individual',
          {
            firstName: input.firstName!,
            middleName: input.middleName!,
            lastName: input.lastName!,
          },
          context,
        );
      else if (input.representative)
        await this.addPerson(
          manager,
          customer.customerId,
          'representative',
          input.representative,
          context,
        );
      const createdValues = Object.assign(
        {},
        this.customerValues(input),
        input.customerType !== 'company'
          ? {
              firstName: input.firstName,
              middleName: input.middleName,
              lastName: input.lastName,
            }
          : {},
      );
      const changes = customerFieldChanges({}, createdValues, [
        ...CUSTOMER_FIELDS,
        'firstName',
        'middleName',
        'lastName',
      ]);
      await this.append(
        manager,
        customer.customerId,
        'customer.created',
        { changedFields: changes.map((change) => change.field) },
        context,
        changes,
      );
      return customer.customerId;
    });
    return this.get(id);
  }

  async update(
    id: number,
    input: UpdateCustomerDto,
    context: UserAuditContext,
  ): Promise<CustomerDetailResponseDto> {
    await this.source.transaction(async (manager) => {
      const current = await this.repository.requireCustomer(id, manager, true);
      assertVersion(input.version, current.version);
      const person = (await this.repository.persons(id, manager)).find(
        (row) => row.personRole === 'individual',
      );
      const merged = plainToInstance(
        CreateCustomerDto,
        Object.assign(
          {},
          current,
          person
            ? {
                firstName: person.firstName,
                middleName: person.middleName,
                lastName: person.lastName,
              }
            : {},
          input,
        ),
      );
      // Unchanged historical contact data must not block unrelated edits or be
      // silently reformatted. Supplied phone values are always validated.
      if (input.phone === undefined) merged.phone = current.phone;
      const errors = (await validate(merged)).filter(
        (error) => input.phone !== undefined || error.property !== 'phone',
      );
      if (errors.length) throw requestValidationError(errors);
      assertCustomerShape(merged, current.customerType);
      if (input.representative)
        throw new CustomerError('customer_representative_separate');
      const values = this.customerValues(merged);
      const privateChanges = customerFieldChanges(
        Object.assign(
          {},
          current,
          person
            ? {
                firstName: person.firstName,
                middleName: person.middleName,
                lastName: person.lastName,
              }
            : {},
        ),
        Object.assign({}, values, {
          firstName: merged.firstName,
          middleName: merged.middleName,
          lastName: merged.lastName,
        }),
        [...CUSTOMER_FIELDS, 'firstName', 'middleName', 'lastName'],
      );
      const changedFields: string[] = CUSTOMER_FIELDS.filter(
        (field) => current[field] !== values[field],
      );
      if (person) {
        for (const field of ['firstName', 'middleName', 'lastName'] as const)
          if (person[field] !== merged[field]) {
            person[field] = merged[field]!;
            changedFields.push(field);
          }
        if (
          changedFields.some((field) =>
            PERSON_FIELDS.includes(field as (typeof PERSON_FIELDS)[number]),
          )
        ) {
          person.version++;
          await manager.save(person);
        }
      }
      if (!changedFields.length) return;
      const changedType = current.customerType !== merged.customerType;
      Object.assign(current, values);
      current.version++;
      await this.repository.saveCustomer(manager, current);
      await this.append(
        manager,
        id,
        changedType ? 'customer.type_changed' : 'customer.updated',
        { changedFields },
        context,
        privateChanges,
      );
    });
    return this.get(id);
  }

  private customerValues(input: CreateCustomerDto) {
    const company = input.customerType === 'company',
      entrepreneur = input.customerType === 'entrepreneur';
    return {
      customerType: input.customerType,
      email: input.email.trim().toLowerCase(),
      phone: input.phone,
      telegram: input.telegram,
      inn: input.inn,
      companyName: company ? input.companyName! : null,
      shortName: company ? input.shortName || null : null,
      kpp: company ? input.kpp! : null,
      ogrn: company ? input.ogrn! : null,
      legalAddress: company ? input.legalAddress! : null,
      registrationPlace: company ? input.registrationPlace! : null,
      ogrnip: entrepreneur ? input.ogrnip! : null,
      registeredAddress: entrepreneur ? input.registeredAddress! : null,
      usesNpd: entrepreneur ? (input.usesNpd ?? false) : false,
    };
  }

  private async addPerson(
    manager: EntityManager,
    customerId: number,
    role: 'individual' | 'representative',
    input: {
      firstName: string;
      middleName: string;
      lastName: string;
      position?: string;
      authority?: string;
    },
    context: UserAuditContext,
  ) {
    return manager.save(
      CustomerPersonEntity,
      manager.create(CustomerPersonEntity, {
        customerId,
        personRole: role,
        firstName: input.firstName,
        middleName: input.middleName,
        lastName: input.lastName,
        position: input.position ?? null,
        authority: input.authority ?? null,
        createdBy: context.userId,
      }),
    );
  }

  async addRepresentative(
    id: number,
    input: RepresentativeInputDto,
    context: UserAuditContext,
  ): Promise<CustomerPersonResponseDto> {
    return this.source.transaction(async (manager) => {
      const customer = await this.repository.requireCustomer(id, manager, true);
      if (customer.customerType !== 'company')
        throw new CustomerError('customer_company_required');
      const person = await this.addPerson(
        manager,
        id,
        'representative',
        input,
        context,
      );
      await this.append(
        manager,
        id,
        'customer.representative_added',
        { personId: person.customerPersonId },
        context,
        customerFieldChanges({}, input, PERSON_FIELDS),
      );
      return publicDto(CustomerPersonResponseDto, person);
    });
  }

  async updateRepresentative(
    id: number,
    personId: number,
    input: UpdateRepresentativeDto,
    context: UserAuditContext,
  ): Promise<CustomerPersonResponseDto> {
    return this.source.transaction(async (manager) => {
      const customer = await this.repository.requireCustomer(id, manager, true);
      if (customer.customerType !== 'company')
        throw new CustomerError('customer_company_required');
      const person = await this.repository.requirePerson(id, personId, manager);
      assertVersion(input.version, person.version);
      const privateChanges = customerFieldChanges(person, input, PERSON_FIELDS);
      const changedFields = PERSON_FIELDS.filter(
        (field) => input[field] !== person[field],
      );
      if (changedFields.length) {
        for (const field of PERSON_FIELDS) person[field] = input[field];
        person.version++;
        await manager.save(person);
        await this.append(
          manager,
          id,
          'customer.representative_updated',
          { personId, changedFields },
          context,
          privateChanges,
        );
      }
      return publicDto(CustomerPersonResponseDto, person);
    });
  }

  async bankAccount(
    id: number,
    input: BankAccountInputDto | UpdateBankAccountDto,
    context: UserAuditContext,
    accountId?: number,
  ): Promise<CustomerBankAccountResponseDto> {
    return this.source.transaction(async (manager) => {
      const customer = await this.repository.requireCustomer(id, manager, true);
      if (customer.customerType !== 'company')
        throw new CustomerError('customer_company_required');
      const account = accountId
        ? await manager.findOneBy(CustomerBankAccountEntity, {
            customerId: id,
            customerBankAccountId: accountId,
          })
        : manager.create(CustomerBankAccountEntity, {
            customerId: id,
            createdBy: context.userId,
            version: 1,
          });
      if (!account) throw new CustomerError('customer_bank_account_not_found');
      if (accountId)
        assertVersion((input as UpdateBankAccountDto).version, account.version);
      const privateChanges = customerFieldChanges(account, input, BANK_FIELDS);
      const changedFields = BANK_FIELDS.filter(
        (field) => account[field] !== input[field],
      );
      for (const field of BANK_FIELDS) account[field] = input[field];
      if (accountId) account.version++;
      await this.repository.saveBankAccount(manager, account);
      await this.append(
        manager,
        id,
        accountId
          ? 'customer.bank_account_updated'
          : 'customer.bank_account_added',
        accountId
          ? { bankAccountId: account.customerBankAccountId, changedFields }
          : { bankAccountId: account.customerBankAccountId },
        context,
        privateChanges,
      );
      return publicDto(CustomerBankAccountResponseDto, account);
    });
  }

  async questionnaire(
    id: number,
    input: CustomerQuestionnaireDto,
    context: UserAuditContext,
  ): Promise<CustomerQuestionnaireResponseDto> {
    return this.source.transaction(async (manager) => {
      await this.repository.requireCustomer(id, manager, true);
      let record = await manager.findOneBy(CustomerQuestionnaireEntity, {
        customerId: id,
      });
      assertVersion(input.version, record?.version ?? 1);
      const privateChanges = customerFieldChanges(
        record ?? {},
        input,
        QUESTIONNAIRE_FIELDS,
      );
      const changedFields = QUESTIONNAIRE_FIELDS.filter(
        (field) => record?.[field] !== input[field],
      );
      record ??= manager.create(CustomerQuestionnaireEntity, {
        customerId: id,
        createdBy: context.userId,
        version: 0,
      });
      for (const field of QUESTIONNAIRE_FIELDS) record[field] = input[field];
      record.version++;
      await manager.save(record);
      await this.append(
        manager,
        id,
        'customer.questionnaire_updated',
        { changedFields },
        context,
        privateChanges,
      );
      return publicDto(CustomerQuestionnaireResponseDto, record);
    });
  }

  async addNote(
    id: number,
    text: string,
    context: UserAuditContext,
  ): Promise<CustomerNoteResponseDto> {
    return this.source.transaction(async (manager) => {
      await this.repository.requireCustomer(id, manager, true);
      const note = await manager.save(
        CustomerNoteEntity,
        manager.create(CustomerNoteEntity, {
          customerId: id,
          text,
          createdBy: context.userId,
        }),
      );
      await this.append(
        manager,
        id,
        'customer.note_added',
        { noteId: note.customerNoteId },
        context,
        customerFieldChanges({}, { text }, ['text']),
      );
      return Object.assign(publicDto(CustomerNoteResponseDto, note), {
        authorDisplayName: await this.repository.noteAuthorName(
          context.userId,
          manager,
        ),
      });
    });
  }

  async notes(
    id: number,
    query: CustomerActivityQueryDto,
  ): Promise<CustomerNotePageResponseDto> {
    await this.repository.requireCustomer(id);
    const cursor = query.cursor ? decodeActivityCursor(query.cursor) : null;
    if (cursor && cursor.source !== 'session')
      throw new CustomerError('customer_note_cursor_invalid');
    const rows = await this.repository.notes(
      id,
      cursor ? { at: cursor.at, id: cursor.id } : null,
      query.limit + 1,
    );
    const hasMore = rows.length > query.limit,
      items = rows.slice(0, query.limit),
      last = items.at(-1);
    return {
      items: items.map((row) => publicDto(CustomerNoteResponseDto, row)),
      nextCursor:
        hasMore && last
          ? encodeActivityCursor({
              source: 'session',
              at: last.createdAt.toISOString(),
              id: String(last.customerNoteId),
            })
          : null,
    };
  }

  async identity(id: number, personId: number) {
    await this.repository.requireCustomer(id);
    await this.repository.requirePerson(id, personId);
    const document = await this.repository.currentIdentity(id, personId);
    return document
      ? publicDto(CustomerIdentityDocumentResponseDto, document)
      : null;
  }

  async updateIdentity(
    id: number,
    personId: number,
    input: CustomerIdentityInputDto,
    context: UserAuditContext,
  ): Promise<CustomerIdentityDocumentResponseDto> {
    return this.source.transaction(async (manager) => {
      await this.repository.requireCustomer(id, manager, true);
      const person = await this.repository.requirePerson(id, personId, manager);
      assertVersion(input.version, person.version);
      assertIdentityDates(input);
      const type = await manager.findOneBy(IdentityDocumentTypeEntity, {
        identityDocumentTypeId: input.documentTypeId,
        enabled: true,
      });
      if (!type) throw new CustomerError('customer_document_type_unavailable');
      assertIdentityFormat(input, type.code);
      const previous = await this.repository.currentIdentity(
        id,
        personId,
        manager,
      );
      const previousDetails = previous
        ? this.privacy.decrypt<object>(
            previous.encryptedDetails,
            `identity:${id}:${personId}`,
          )
        : {};
      if (previous) {
        previous.isCurrent = false;
        await manager.save(previous);
      }
      const details = Object.fromEntries(
        IDENTITY_FIELDS.filter((field) => input[field] !== undefined).map(
          (field) => [field, input[field]],
        ),
      );
      const document = await manager.save(
        CustomerIdentityDocumentEntity,
        manager.create(CustomerIdentityDocumentEntity, {
          customerId: id,
          customerPersonId: personId,
          revision: (previous?.revision ?? 0) + 1,
          isCurrent: true,
          documentTypeId: input.documentTypeId,
          encryptedDetails: this.privacy.encrypt(
            details,
            `identity:${id}:${personId}`,
          ),
          numberMask: `•••• ${input.number.slice(-2)}`,
          createdBy: context.userId,
        }),
      );
      person.version++;
      await manager.save(person);
      await this.append(
        manager,
        id,
        'customer.identity_document_updated',
        {
          personId,
          documentId: document.customerIdentityDocumentId,
          revision: document.revision,
        },
        context,
        customerFieldChanges(previousDetails, details, IDENTITY_FIELDS),
      );
      return publicDto(CustomerIdentityDocumentResponseDto, document);
    });
  }

  async reveal(
    id: number,
    personId: number,
    context: UserAuditContext,
  ): Promise<Omit<CustomerIdentityInputDto, 'version'>> {
    return this.source.transaction(async (manager) => {
      await this.repository.requireCustomer(id, manager, true);
      await this.repository.requirePerson(id, personId, manager);
      const document = await this.repository.currentIdentity(
        id,
        personId,
        manager,
      );
      if (!document) throw new CustomerError('customer_identity_missing');
      const details = this.privacy.decrypt<
        Omit<CustomerIdentityInputDto, 'version'>
      >(document.encryptedDetails, `identity:${id}:${personId}`);
      await this.append(
        manager,
        id,
        'customer.pii_viewed',
        { personId, documentId: document.customerIdentityDocumentId },
        context,
      );
      return details;
    });
  }

  async review(
    id: number,
    input: CustomerReviewInputDto,
    context: UserAuditContext,
  ): Promise<CustomerReviewResponseDto> {
    return this.source.transaction(async (manager) => {
      const customer = await this.repository.requireCustomer(id, manager, true);
      assertVersion(input.version, customer.version);
      if (input.rightToStayRequired && input.kind !== 'identity_document')
        throw new CustomerError('customer_stay_review_invalid');
      if (
        customer.customerType === 'company' &&
        input.kind === 'kyc' &&
        input.personId
      )
        throw new CustomerError('customer_review_context_invalid');
      if (input.sourceCompanyCheckId) {
        if (
          customer.customerType !== 'company' ||
          input.kind !== 'kyc' ||
          input.personId
        )
          throw new CustomerError('customer_review_context_invalid');
        await this.repository.requireCompanyCheckEvidenceForReview(
          customer,
          input.sourceCompanyCheckId,
          manager,
        );
      }
      const persons = await this.repository.persons(id, manager);
      const person = input.personId
        ? await this.repository.requirePerson(id, input.personId, manager)
        : customer.customerType === 'company'
          ? null
          : persons[0]!;
      if (input.kind !== 'kyc' && !person)
        throw new CustomerError('customer_representative_required');
      if (
        input.kind === 'representative_authority' &&
        customer.customerType !== 'company'
      )
        throw new CustomerError('customer_authority_context_invalid');
      const document = person
        ? await this.repository.currentIdentity(
            id,
            person.customerPersonId,
            manager,
          )
        : null;
      if (
        ['identity_document', 'representative_authority'].includes(
          input.kind,
        ) &&
        !document
      )
        throw new CustomerError('customer_identity_missing');
      if (
        input.expiresOn &&
        input.expiresOn < moscowToday() &&
        input.state === 'passed'
      )
        throw new CustomerError('customer_review_expired');
      const review = await manager.save(
        CustomerReviewEntity,
        manager.create(CustomerReviewEntity, {
          customerId: id,
          customerPersonId: person?.customerPersonId ?? null,
          customerIdentityDocumentId:
            document?.customerIdentityDocumentId ?? null,
          customerVersion: customer.version,
          sourceCompanyCheckId: input.sourceCompanyCheckId ?? null,
          personVersion: person?.version ?? null,
          kind: input.kind,
          state: input.state,
          evidence: input.evidence,
          expiresOn: input.expiresOn ?? null,
          rightToStayRequired: input.rightToStayRequired ?? false,
          createdBy: context.userId,
        }),
      );
      await this.append(
        manager,
        id,
        'customer.review_recorded',
        {
          reviewId: review.customerReviewId,
          kind: review.kind,
          state: review.state,
        },
        context,
        customerFieldChanges({}, input, [
          'kind',
          'state',
          'evidence',
          'expiresOn',
          'rightToStayRequired',
        ]),
      );
      return publicDto(CustomerReviewResponseDto, review);
    });
  }

  async addWallet(
    id: number,
    input: CustomerWalletInputDto,
    context: UserAuditContext,
  ): Promise<CustomerWalletResponseDto> {
    const canonical = canonicalWallet(input.network, input.address);
    return this.source.transaction(async (manager) => {
      await this.repository.requireCustomer(id, manager, true);
      const wallet = await this.repository.saveWallet(
        manager,
        manager.create(CustomerWalletEntity, {
          customerId: id,
          network: input.network,
          address: input.address,
          canonicalAddress: canonical,
          label: input.label,
          ownershipStatus: 'pending',
          verificationMethod: null,
          verificationEvidence: null,
          verifiedBy: null,
          verifiedAt: null,
          createdBy: context.userId,
        }),
      );
      await this.append(
        manager,
        id,
        'customer.wallet_added',
        { walletId: wallet.customerWalletId },
        context,
        customerFieldChanges({}, input, ['network', 'address', 'label']),
      );
      return publicDto(CustomerWalletResponseDto, wallet);
    });
  }

  async deleteWallet(
    id: number,
    walletId: number,
    version: number,
    context: UserAuditContext,
  ): Promise<void> {
    await this.source.transaction(async (manager) => {
      await this.repository.requireCustomer(id, manager, true);
      const wallet = await manager.findOneBy(CustomerWalletEntity, {
        customerId: id,
        customerWalletId: walletId,
      });
      if (!wallet) throw new CustomerError('customer_wallet_not_found');
      assertVersion(version, wallet.version);
      await manager.softDelete(CustomerWalletVerificationEntity, {
        customerId: id,
        customerWalletId: walletId,
      });
      await manager.softDelete(CustomerWalletEntity, {
        customerId: id,
        customerWalletId: walletId,
      });
      await this.append(
        manager,
        id,
        'customer.wallet_deleted',
        { walletId },
        context,
      );
    });
  }

  async readiness(
    id: number,
    personId?: number,
  ): Promise<CustomerReadinessDto> {
    const rows = await this.repository.detail(id);
    return this.evaluateReadiness(rows, personId);
  }
  private evaluateReadiness(
    rows: Awaited<ReturnType<CustomerRepository['detail']>>,
    personId?: number,
  ): CustomerReadinessDto {
    const id = rows.customer.customerId;
    if (rows.customer.customerType === 'company' && !personId)
      throw new CustomerError('customer_representative_required');
    const person = personId
      ? rows.persons.find((row) => row.customerPersonId === personId)
      : rows.persons[0];
    if (!person) throw new CustomerError('customer_person_not_found');
    const document = rows.identityDocuments.find(
      (row) => row.customerPersonId === person.customerPersonId,
    );
    const today = moscowToday();
    const details = document
      ? this.privacy.decrypt<CustomerIdentityInputDto>(
          document.encryptedDetails,
          `identity:${id}:${person.customerPersonId}`,
        )
      : null;
    const applicable = (kind: CustomerReviewInputDto['kind']) => {
      const companyKyc =
        kind === 'kyc' && rows.customer.customerType === 'company';
      const latest = rows.reviews.find(
        (row) =>
          row.kind === kind &&
          row.customerPersonId ===
            (companyKyc ? null : person.customerPersonId),
      );
      if (
        !latest ||
        latest.state !== 'passed' ||
        latest.customerVersion !== rows.customer.version ||
        (latest.expiresOn && latest.expiresOn < today)
      )
        return false;
      if (
        !companyKyc &&
        (latest.personVersion !== person.version ||
          latest.customerIdentityDocumentId !==
            (document?.customerIdentityDocumentId ?? null))
      )
        return false;
      if (
        latest.rightToStayRequired &&
        (!details?.rightToStayDocument ||
          !details.rightToStayExpiresAt ||
          details.rightToStayExpiresAt < today)
      )
        return false;
      return true;
    };
    const checks = [
      { code: 'kyc', label: 'Проверка KYC', passed: applicable('kyc') },
      {
        code: 'identity_document',
        label: 'Проверенный действующий документ',
        passed:
          !!details &&
          (!details.expiresAt || details.expiresAt >= today) &&
          applicable('identity_document'),
      },
      {
        code: 'consent',
        label: 'Подписанное согласие по утверждённому шаблону',
        passed: rows.consents.some(
          (row) =>
            row.customerPersonId === person.customerPersonId &&
            row.customerIdentityDocumentId ===
              document?.customerIdentityDocumentId &&
            row.state === 'signed_uploaded' &&
            !row.placeholder &&
            rows.documents.some(
              (file) =>
                file.documentFileId === row.signedFileId &&
                file.state === 'available',
            ),
        ),
      },
      {
        code: 'wallet',
        label: 'Добавлен кошелёк',
        passed: rows.wallets.length > 0,
      },
    ];
    if (rows.customer.customerType === 'company')
      checks.push({
        code: 'representative_authority',
        label: 'Проверенные полномочия представителя',
        passed: applicable('representative_authority'),
      });
    return {
      ready: checks.every((check) => check.passed),
      checks,
      missingSteps: checks
        .filter((check) => !check.passed)
        .map((check) => check.code),
      evaluatedAt: new Date().toISOString(),
      version: rows.customer.version,
    };
  }

  async activity(
    id: number,
    query: CustomerActivityQueryDto,
  ): Promise<CustomerActivityPageDto> {
    const cursor = query.cursor ? decodeActivityCursor(query.cursor) : null;
    if (cursor && cursor.source !== 'audit')
      throw new CustomerError('customer_activity_cursor_invalid');
    const rows = await this.repository.activity(
      id,
      cursor ? { at: cursor.at, id: cursor.id } : null,
      query.limit + 1,
    );
    const items = rows.slice(0, query.limit),
      last = items.at(-1);
    return {
      items,
      nextCursor:
        rows.length > query.limit && last
          ? encodeActivityCursor({
              source: 'audit',
              at: last.occurredAt.toISOString(),
              id: last.id,
            })
          : null,
    };
  }
}
