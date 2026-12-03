import { CustomerHistoryService } from './customer-history.service.js';
import { CustomersService } from './customers.service.js';
import {
  CreateCustomerDto,
  ListCustomersDto,
} from '../dto/customer-input.dto.js';
import { plainToInstance } from 'class-transformer';
import { CountryEntity } from '../entity/country.entity.js';
import { CustomerEntity } from '../entity/customer.entity.js';
import { CustomerPersonEntity } from '../entity/customer-person.entity.js';
import { CustomerBankAccountEntity } from '../entity/customer-bank-account.entity.js';
import { CustomerQuestionnaireEntity } from '../entity/customer-questionnaire.entity.js';
import { CustomerNoteEntity } from '../entity/customer-note.entity.js';
import { CustomerIdentityDocumentEntity } from '../entity/customer-identity-document.entity.js';
import { CustomerWalletEntity } from '../entity/customer-wallet.entity.js';
import { IdentityDocumentTypeEntity } from '../entity/identity-document-type.entity.js';
import { AuditContextFactory } from '../../audit/service/audit-context.factory.js';
import { randomUUID } from 'node:crypto';

const dates = {
  createdAt: new Date('2026-11-22T00:00:00Z'),
  updatedAt: new Date('2026-11-22T00:00:00Z'),
  deletedAt: null,
  createdBy: 1,
};
function fixture() {
  const customer: CustomerEntity = Object.assign(new CustomerEntity(), dates, {
    customerId: 12,
    customerType: 'individual' as const,
    email: 'customer@example.com',
    phone: '+79001234567',
    telegram: '@customer',
    inn: '123456789012',
    companyName: null,
    shortName: null,
    kpp: null,
    ogrn: null,
    ogrnip: null,
    legalAddress: null,
    registrationPlace: null,
    registeredAddress: null,
    usesNpd: false,
    version: 1,
  });
  const person = Object.assign(new CustomerPersonEntity(), dates, {
    customerPersonId: 3,
    customerId: 12,
    personRole: 'individual' as const,
    firstName: 'Иван',
    middleName: 'Иванович',
    lastName: 'Иванов',
    position: null,
    authority: null,
    version: 1,
  });
  const identity = Object.assign(new CustomerIdentityDocumentEntity(), dates, {
    customerIdentityDocumentId: 4,
    customerId: 12,
    customerPersonId: 3,
    revision: 1,
    isCurrent: true,
    documentTypeId: 1,
    encryptedDetails: 'ciphertext',
    numberMask: '•••• 45',
  });
  const details = {
    documentTypeId: 1,
    birthDate: '1990-01-01',
    citizenship: 'Казахстан',
    address: 'Test address',
    number: 'AB12345',
    issuedAt: '2020-01-01',
    issuedBy: 'Authority',
    issuingCountry: 'Казахстан',
    expiresAt: '2099-01-01',
  };
  const rows = {
    walletVerifications: [],
    customer,
    persons: [person],
    identityDocuments: [identity],
    reviews: [] as Array<Record<string, unknown>>,
    bankAccounts: [],
    questionnaire: null,
    wallets: [] as Array<Record<string, unknown>>,
    documents: [] as Array<Record<string, unknown>>,
    consents: [] as Array<Record<string, unknown>>,
  };
  const manager = {
    softDelete: vi.fn(async () => ({})),
    create: vi.fn((type: new () => object, value: object) =>
      Object.assign(new type(), value),
    ),
    save: vi.fn(async (target: object | Function, value?: object) => {
      const row = (value ?? target) as Record<string, unknown>;
      Object.assign(row, dates);
      for (const key of [
        'customerId',
        'customerPersonId',
        'customerBankAccountId',
        'customerQuestionnaireId',
        'customerNoteId',
        'customerIdentityDocumentId',
        'customerReviewId',
        'customerWalletId',
      ])
        if (row[key] === undefined) row[key] = 12;
      row.version ??= 1;
      return row;
    }),
    find: vi.fn(async () => []),
    findOneBy: vi.fn(async () => null),
  };
  const source = {
    manager,
    transaction: vi.fn(async (work: (manager: unknown) => unknown) =>
      work(manager),
    ),
  };
  const repository = {
    configurationReferences: vi.fn(async () => ({
      countries: [] as CountryEntity[],
      types: [] as IdentityDocumentTypeEntity[],
    })),
    saveCustomer: vi.fn(async (_manager: unknown, row: object) =>
      manager.save(row),
    ),
    saveBankAccount: vi.fn(async (_manager: unknown, row: object) =>
      manager.save(row),
    ),
    saveWallet: vi.fn(async (_manager: unknown, row: object) =>
      manager.save(row),
    ),
    requireCustomer: vi.fn(async () => customer),
    requirePerson: vi.fn(async () => person),
    persons: vi.fn(async () => [person]),
    currentIdentity: vi.fn(async () => identity),
    detail: vi.fn(async () => rows),
    detailMany: vi.fn(async () => new Map([[12, rows]])),
    directory: vi.fn(async () => ({
      items: [
        Object.assign({}, customer, { displayName: 'Иванов Иван Иванович' }),
      ],
      total: 1,
      page: 1,
      limit: 25,
    })),
    notes: vi.fn(async () => []),
    noteAuthorName: vi.fn(async () => 'Администратор Иван Иванович'),
    activity: vi.fn(async () => []),
  };
  const audit = { append: vi.fn(async () => {}) },
    privacy = {
      encrypt: vi.fn(() => 'protected'),
      decrypt: vi.fn(() => details),
    };
  const context = new AuditContextFactory().fromUser(
    { userId: 1, sessionUuid: randomUUID() },
    randomUUID(),
  );
  const service = new CustomersService(
    source as never,
    repository as never,
    new CustomerHistoryService(
      source as never,
      repository as never,
      privacy as never,
      audit as never,
    ),
    privacy as never,
  );
  return {
    service,
    source,
    repository,
    manager,
    audit,
    privacy,
    context,
    customer,
    person,
    identity,
    details,
    rows,
  };
}
const input = () =>
  plainToInstance(CreateCustomerDto, {
    customerType: 'individual',
    firstName: 'Иван',
    middleName: 'Иванович',
    lastName: 'Иванов',
    email: 'customer@example.com',
    phone: '+79001234567',
    telegram: '@customer',
    inn: '123456789012',
  });

describe('CustomersService', () => {
  it('returns minimal public shapes and explicit unavailable statistics', async () => {
    const f = fixture();
    const list = await f.service.list(new ListCustomersDto());
    expect(list.items[0]?.statistics.available).toBe(false);
    const detail = await f.service.get(12);
    expect(detail.displayName).toBe('Иванов Иван Иванович');
    expect(JSON.stringify(detail)).not.toContain('ciphertext');
    expect(JSON.stringify(detail)).not.toContain('encryptedDetails');
    f.customer.companyName = 'Company';
    expect((await f.service.get(12)).displayName).toBe('Company');
    const type = Object.assign(new IdentityDocumentTypeEntity(), dates, {
      identityDocumentTypeId: 1,
      code: 'passport',
      name: 'Паспорт',
      enabled: true,
      rulesVersion: 1,
    });
    const country = Object.assign(new CountryEntity(), {
      countryId: 1,
      code: 'KZ',
      name: 'Казахстан',
      callingCode: '7',
      enabled: true,
    });
    f.repository.configurationReferences.mockResolvedValue({
      countries: [country],
      types: [type],
    });
    const configuration = await f.service.configuration();
    expect(configuration.consentTemplatePlaceholder).toBe(false);
    expect(configuration.countries).toEqual([
      { countryId: 1, code: 'KZ', name: 'Казахстан', callingCode: '7' },
    ]);
    expect(configuration.documentFormats).toEqual(
      expect.arrayContaining([expect.objectContaining({ code: 'kz-id-v1' })]),
    );
    expect(f.repository.configurationReferences).toHaveBeenCalledOnce();
  });
  it('creates a personal card with trusted actor and a separate persona', async () => {
    const f = fixture();
    vi.spyOn(f.service, 'get').mockResolvedValue({ customerId: 12 } as never);
    await f.service.create(input(), f.context);
    expect(f.manager.create).toHaveBeenCalledWith(
      CustomerPersonEntity,
      expect.objectContaining({ middleName: 'Иванович', createdBy: 1 }),
    );
    expect(f.audit.append).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'customer.created', resourceId: '12' }),
      f.context,
      f.manager,
    );
  });
  it('creates a company with an optional initial representative and keeps corporate fields separate', async () => {
    const f = fixture();
    vi.spyOn(f.service, 'get').mockResolvedValue({ customerId: 12 } as never);
    await f.service.create(
      Object.assign(input(), {
        customerType: 'company',
        inn: '1234567890',
        companyName: 'Company',
        kpp: '123456789',
        ogrn: '1234567890123',
        legalAddress: 'Address',
        registrationPlace: 'Place',
        representative: {
          firstName: 'Иван',
          middleName: 'Иванович',
          lastName: 'Иванов',
          position: 'Директор',
          authority: 'Устав',
        },
      }),
      f.context,
    );
    expect(f.manager.create).toHaveBeenCalledWith(
      CustomerEntity,
      expect.objectContaining({ companyName: 'Company', ogrnip: null }),
    );
    expect(f.manager.create).toHaveBeenCalledWith(
      CustomerPersonEntity,
      expect.objectContaining({
        personRole: 'representative',
        position: 'Директор',
      }),
    );
  });
  it('updates only validated current data, audits changed field names and rejects stale versions', async () => {
    const f = fixture();
    vi.spyOn(f.service, 'get').mockResolvedValue({ customerId: 12 } as never);
    await f.service.update(
      12,
      { version: 1, middleName: 'Петрович' },
      f.context,
    );
    expect(f.person.version).toBe(2);
    expect(f.customer.version).toBe(2);
    expect(f.audit.append).toHaveBeenCalledWith(
      expect.objectContaining({
        payloadVersion: 2,
        details: expect.objectContaining({
          changedFields: ['middleName'],
          changes: [],
        }),
      }),
      f.context,
      f.manager,
    );
    await expect(
      f.service.update(
        12,
        { version: 1, email: 'next@example.com' },
        f.context,
      ),
    ).rejects.toThrow('customer_version_conflict');
    await expect(
      f.service.update(12, { version: 2, email: 'invalid' }, f.context),
    ).rejects.toThrow('validation_failed');
  });
  it('leaves unchanged edits quiet and records personal type changes', async () => {
    const f = fixture();
    vi.spyOn(f.service, 'get').mockResolvedValue({ customerId: 12 } as never);
    await f.service.update(12, { version: 1 }, f.context);
    expect(f.audit.append).not.toHaveBeenCalled();
    await f.service.update(
      12,
      {
        version: 1,
        customerType: 'entrepreneur',
        ogrnip: '123456789012345',
        registeredAddress: 'Адрес',
      },
      f.context,
    );
    expect(f.audit.append).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'customer.type_changed' }),
      f.context,
      f.manager,
    );
  });
  it('requires company context and parent ownership for representative changes', async () => {
    const f = fixture(),
      representative = {
        firstName: 'Анна',
        middleName: 'Петровна',
        lastName: 'Проверка',
        position: 'Директор',
        authority: 'Устав',
      };
    await expect(
      f.service.addRepresentative(12, representative, f.context),
    ).rejects.toThrow('customer_company_required');
    f.customer.customerType = 'company';
    await f.service.addRepresentative(12, representative, f.context);
    await f.service.updateRepresentative(
      12,
      3,
      { ...representative, version: 1 },
      f.context,
    );
    expect(f.person.version).toBe(2);
    f.repository.requirePerson.mockRejectedValue(new Error('not owned'));
    await expect(
      f.service.updateRepresentative(
        12,
        3,
        { ...representative, version: 2 },
        f.context,
      ),
    ).rejects.toThrow('not owned');
  });
  it('validates company account ownership and version before writing', async () => {
    const f = fixture(),
      body = {
        bank: 'Bank',
        bik: '012345678',
        accountNumber: '00000000000000000001',
        correspondentAccount: '00000000000000000002',
      };
    await expect(f.service.bankAccount(12, body, f.context)).rejects.toThrow(
      'customer_company_required',
    );
    f.customer.customerType = 'company';
    await f.service.bankAccount(12, body, f.context);
    await expect(
      f.service.bankAccount(12, { ...body, version: 1 }, f.context, 5),
    ).rejects.toThrow('customer_bank_account_not_found');
    f.manager.findOneBy.mockResolvedValue(
      Object.assign(new CustomerBankAccountEntity(), dates, body, {
        customerBankAccountId: 5,
        version: 1,
      }) as never,
    );
    await f.service.bankAccount(12, { ...body, version: 1 }, f.context, 5);
    expect(f.audit.append).toHaveBeenLastCalledWith(
      expect.objectContaining({ action: 'customer.bank_account_updated' }),
      f.context,
      f.manager,
    );
  });
  it('keeps questionnaire answers and authored notes separate from the audit payload', async () => {
    const f = fixture();
    const body = {
      version: 1,
      activityDescription: 'Work',
      purchasePurpose: 'Buy',
      salePurpose: 'Sell',
    };
    await f.service.questionnaire(12, body, f.context);
    expect(f.audit.append).toHaveBeenLastCalledWith(
      expect.objectContaining({
        details: expect.objectContaining({
          changedFields: [
            'activityDescription',
            'purchasePurpose',
            'salePurpose',
          ],
        }),
      }),
      f.context,
      f.manager,
    );
    f.manager.findOneBy.mockResolvedValue(
      Object.assign(new CustomerQuestionnaireEntity(), body, {
        version: 2,
      }) as never,
    );
    await expect(f.service.questionnaire(12, body, f.context)).rejects.toThrow(
      'customer_version_conflict',
    );
    await f.service.addNote(12, 'Private note', f.context);
    expect(f.audit.append).toHaveBeenLastCalledWith(
      expect.objectContaining({
        details: expect.objectContaining({ noteId: 12 }),
      }),
      f.context,
      f.manager,
    );
  });
  it('encodes stable note and audit cursors and rejects the wrong cursor source', async () => {
    const f = fixture();
    const note = (id: number) =>
      Object.assign(new CustomerNoteEntity(), dates, {
        customerNoteId: id,
        customerId: 12,
        text: 'note',
      });
    f.repository.notes.mockResolvedValue([note(3), note(2), note(1)] as never);
    const notes = await f.service.notes(12, { limit: 2 });
    expect(notes.items).toHaveLength(2);
    expect(notes.nextCursor).not.toBeNull();
    await f.service.notes(12, { limit: 2, cursor: notes.nextCursor! });
    await expect(
      f.service.activity(12, { limit: 2, cursor: notes.nextCursor! }),
    ).rejects.toThrow('cursor_invalid');
    const event = (id: string) => ({
      id,
      occurredAt: dates.createdAt,
      action: 'customer.created',
      actorUserId: 1,
      effectiveUserId: 1,
      actorDisplayName: 'Admin',
      impersonationSessionUuid: null,
      details: {},
    });
    f.repository.activity.mockResolvedValue([
      event(randomUUID()),
      event(randomUUID()),
    ] as never);
    const activity = await f.service.activity(12, { limit: 1 });
    expect(activity.nextCursor).not.toBeNull();
    await expect(
      f.service.notes(12, { limit: 1, cursor: activity.nextCursor! }),
    ).rejects.toThrow('cursor_invalid');
  });
  it('creates encrypted immutable identity revisions and exposes only the safe mask', async () => {
    const f = fixture();
    f.manager.findOneBy.mockResolvedValue({
      identityDocumentTypeId: 1,
    } as never);
    const response = await f.service.updateIdentity(
      12,
      3,
      { ...f.details, version: 1 },
      f.context,
    );
    expect(response.numberMask).toBe('•••• 45');
    expect(f.identity.isCurrent).toBe(false);
    expect(f.person.version).toBe(2);
    expect(f.privacy.encrypt).toHaveBeenCalledWith(
      expect.objectContaining({ number: 'AB12345' }),
      'identity:12:3',
    );
    expect((await f.service.identity(12, 3))?.numberMask).toBe('•••• 45');
    f.repository.currentIdentity.mockResolvedValue(null as never);
    expect(await f.service.identity(12, 3)).toBeNull();
  });
  it('rejects invalid document dates and disabled document types', async () => {
    const f = fixture();
    await expect(
      f.service.updateIdentity(
        12,
        3,
        { ...f.details, issuedAt: '1900-01-01', version: 1 },
        f.context,
      ),
    ).rejects.toThrow('customer_document_dates_invalid');
    await expect(
      f.service.updateIdentity(12, 3, { ...f.details, version: 1 }, f.context),
    ).rejects.toThrow('customer_document_type_unavailable');
  });
  it('commits an access fact before returning sensitive details, failing closed if audit fails', async () => {
    const f = fixture();
    expect((await f.service.reveal(12, 3, f.context)).number).toBe('AB12345');
    f.audit.append.mockRejectedValue(new Error('audit unavailable'));
    await expect(f.service.reveal(12, 3, f.context)).rejects.toThrow(
      'audit unavailable',
    );
    f.repository.currentIdentity.mockResolvedValue(null as never);
    await expect(f.service.reveal(12, 3, f.context)).rejects.toThrow(
      'customer_identity_missing',
    );
  });
  it('records evidence against current versions and rejects expired positive decisions', async () => {
    const f = fixture();
    const body = {
      version: 1,
      kind: 'identity_document' as const,
      state: 'passed' as const,
      evidence: 'Reviewed original',
    };
    await f.service.review(12, body, f.context);
    expect(f.manager.create).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        customerVersion: 1,
        personVersion: 1,
        customerIdentityDocumentId: 4,
        createdBy: 1,
      }),
    );
    await expect(
      f.service.review(12, { ...body, expiresOn: '2000-01-01' }, f.context),
    ).rejects.toThrow('customer_review_expired');
    await expect(
      f.service.review(
        12,
        { ...body, kind: 'representative_authority' },
        f.context,
      ),
    ).rejects.toThrow('customer_authority_context_invalid');
    f.repository.currentIdentity.mockResolvedValue(null as never);
    await expect(f.service.review(12, body, f.context)).rejects.toThrow(
      'customer_identity_missing',
    );
    f.customer.customerType = 'company';
    await expect(
      f.service.review(12, { ...body, kind: 'kyc', personId: 3 }, f.context),
    ).rejects.toThrow('customer_review_context_invalid');
    await expect(
      f.service.review(
        12,
        { ...body, kind: 'kyc', rightToStayRequired: true },
        f.context,
      ),
    ).rejects.toThrow('customer_stay_review_invalid');
    await expect(f.service.review(12, body, f.context)).rejects.toThrow(
      'customer_representative_required',
    );
  });
  it('adds a canonical wallet and soft-deletes it with audit and version checks', async () => {
    const f = fixture();
    await f.service.addWallet(
      12,
      {
        network: 'ERC20',
        address: '0xAB00000000000000000000000000000000000001',
        label: 'Primary',
      },
      f.context,
    );
    expect(f.manager.create).toHaveBeenCalledWith(
      CustomerWalletEntity,
      expect.objectContaining({
        canonicalAddress: '0xab00000000000000000000000000000000000001',
      }),
    );
    await expect(f.service.deleteWallet(12, 9, 1, f.context)).rejects.toThrow(
      'customer_wallet_not_found',
    );
    f.manager.findOneBy.mockResolvedValue(
      Object.assign(new CustomerWalletEntity(), {
        customerWalletId: 9,
        customerId: 12,
        version: 1,
      }) as never,
    );
    await expect(f.service.deleteWallet(12, 9, 2, f.context)).rejects.toThrow(
      'customer_version_conflict',
    );
    await f.service.deleteWallet(12, 9, 1, f.context);
    expect(f.manager.softDelete).toHaveBeenCalledWith(CustomerWalletEntity, {
      customerId: 12,
      customerWalletId: 9,
    });
    expect(f.audit.append).toHaveBeenLastCalledWith(
      expect.objectContaining({
        action: 'customer.wallet_deleted',
        details: { walletId: 9 },
      }),
      f.context,
      f.manager,
    );
  });
  it('derives readiness from all current decisions, documents, consent and wallet facts', async () => {
    const f = fixture();
    const review = (kind: string) => ({
      kind,
      customerPersonId: 3,
      customerIdentityDocumentId: 4,
      customerVersion: 1,
      personVersion: 1,
      state: 'passed',
      expiresOn: null,
      rightToStayRequired: false,
    });
    f.rows.reviews = [review('kyc'), review('identity_document')];
    f.rows.wallets = [{ ownershipStatus: 'pending' }];
    f.rows.consents = [
      {
        customerPersonId: 3,
        customerIdentityDocumentId: 4,
        state: 'signed_uploaded',
        signedFileId: 'file',
        placeholder: false,
      },
    ];
    f.rows.documents = [{ documentFileId: 'file', state: 'available' }];
    expect((await f.service.readiness(12)).ready).toBe(true);
    f.rows.consents[0]!.placeholder = true;
    expect((await f.service.readiness(12)).ready).toBe(false);
    f.rows.consents[0]!.placeholder = false;
    f.rows.reviews[1]!.rightToStayRequired = true;
    expect(
      (await f.service.readiness(12)).checks.find(
        (check) => check.code === 'identity_document',
      )?.passed,
    ).toBe(false);
    Object.assign(f.details, {
      rightToStayDocument: 'Stay permit',
      rightToStayExpiresAt: '2099-01-01',
    });
    expect((await f.service.readiness(12)).ready).toBe(true);
    f.rows.reviews[0]!.expiresOn = '2000-01-01';
    expect((await f.service.readiness(12)).ready).toBe(false);
  });
  it('requires company representative selection and separate corporate/authority checks', async () => {
    const f = fixture();
    f.customer.customerType = 'company';
    await expect(f.service.readiness(12)).rejects.toThrow(
      'customer_representative_required',
    );
    await expect(f.service.readiness(12, 99)).rejects.toThrow(
      'customer_person_not_found',
    );
    expect(
      (await f.service.readiness(12, 3)).checks.some(
        (row) => row.code === 'representative_authority',
      ),
    ).toBe(true);
  });
  it('propagates a repository outage for the HTTP boundary to present safely', async () => {
    const f = fixture();
    const failure = new Error('database failure');
    f.repository.directory.mockRejectedValueOnce(failure);
    await expect(f.service.list(new ListCustomersDto())).rejects.toBe(failure);
  });
});
