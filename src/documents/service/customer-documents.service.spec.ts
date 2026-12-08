import { CustomerPolicy } from '../../authorization/policy/customer.policy.js';
import { randomUUID } from 'node:crypto';
import { CustomerDocumentsService } from './customer-documents.service.js';
import { DocumentFileEntity } from '../entity/document-file.entity.js';
import { CustomerConsentEntity } from '../../customers/entity/customer-consent.entity.js';
import { CustomerEntity } from '../../customers/entity/customer.entity.js';
import { CustomerPersonEntity } from '../../customers/entity/customer-person.entity.js';
import { AuditContextFactory } from '../../audit/service/audit-context.factory.js';
import { TEST_PNG } from '../../../test/fixtures/document.fixture.js';
import type { AuthPrincipal } from '../../auth/auth.types.js';

function fixture() {
  const principal: AuthPrincipal = {
    userId: 1,
    email: 'admin@example.com',
    role: { roleId: 1, code: 'administrator', name: 'Admin' },
    sessionUuid: randomUUID(),
    authenticationMethods: ['pwd', 'mfa'],
    mfaEnrollmentRequired: false,
  };
  const context = new AuditContextFactory().fromUser(principal, randomUUID());
  const customer: CustomerEntity = Object.assign(new CustomerEntity(), {
    customerId: 12,
    customerType: 'individual',
    companyName: null,
    inn: '012345678901',
  });
  const person: CustomerPersonEntity = Object.assign(
    new CustomerPersonEntity(),
    {
      customerPersonId: 3,
      firstName: 'Иван',
      middleName: 'Иванович',
      lastName: '<Проверка>',
    },
  );
  const file: DocumentFileEntity = Object.assign(new DocumentFileEntity(), {
    customerId: 12,
    customerPersonId: 3,
    documentFileId: randomUUID(),
    kind: 'consent',
    originalName: 'signed.png',
    storageKey: randomUUID(),
    mimeType: 'image/png',
    sha256: 'hash',
    state: 'pending_storage',
  });
  const consent: CustomerConsentEntity = Object.assign(
    new CustomerConsentEntity(),
    {
      customerConsentId: randomUUID(),
      customerId: 12,
      customerPersonId: 3,
      customerIdentityDocumentId: 4,
      templateVersion: 'placeholder-2026-11-22-v1',
      encryptedSnapshot: 'consent',
      state: 'generated',
      signedFileId: null,
      placeholder: true,
    },
  );
  const identity = {
    customerIdentityDocumentId: 4,
    encryptedDetails: 'identity',
  };
  const details = {
    birthDate: '1990-01-01',
    citizenship: 'Казахстан',
    address: '<private>',
    documentTypeId: 1,
    number: 'AB12345',
    issuedAt: '2020-01-01',
    issuedBy: 'Authority',
    issuingCountry: 'Казахстан',
  };
  const manager = {
    create: vi.fn((type: new () => object, value: object) =>
      Object.assign(new type(), value),
    ),
    save: vi.fn(async (target: object | Function, value?: object) =>
      Object.assign(value ?? target, { documentFileId: file.documentFileId }),
    ),
  };
  const customers = {
    transaction: vi.fn(async (work: (manager: unknown) => unknown) =>
      work(manager),
    ),
    append: vi.fn(async () => {}),
  };
  const customerRepository = {
    requireCustomer: vi.fn(async () => customer),
    requirePerson: vi.fn(async () => person),
    persons: vi.fn(async () => [person]),
    currentIdentity: vi.fn(async () => identity),
  };
  const repository = {
    requireFile: vi.fn(async () => file),
    requireConsent: vi.fn(async () => consent),
    reserveConsentId: vi.fn(async () => consent.customerConsentId),
  };
  const storage = {
    stage: vi.fn(async () => {}),
    load: vi.fn(async () => TEST_PNG),
    finalize: vi.fn(async () => {}),
  };
  const privacy = {
    encrypt: vi.fn(() => 'protected'),
    decrypt: vi.fn((value: string) =>
      value === 'identity'
        ? details
        : { personName: '<Проверка>', companyName: null, identity: details },
    ),
  };
  const capabilities = { allows: vi.fn(() => true) },
    audit = { append: vi.fn(async () => {}) };
  const service = new CustomerDocumentsService(
    customers as never,
    { transaction: customers.transaction } as never,
    customerRepository as never,
    repository as never,
    storage as never,
    privacy as never,
    capabilities as never,
    audit as never,
    new CustomerPolicy(capabilities as never),
  );
  return {
    service,
    context,
    principal,
    customer,
    person,
    file,
    consent,
    identity,
    details,
    manager,
    customers,
    customerRepository,
    repository,
    storage,
    privacy,
    capabilities,
    audit,
  };
}

describe('CustomerDocumentsService', () => {
  it('validates ownership and sensitive-data rights before staging a private upload', async () => {
    const f = fixture();
    f.capabilities.allows.mockReturnValue(false);
    await expect(
      f.service.upload(
        12,
        { kind: 'identity' },
        { buffer: TEST_PNG, originalname: 'id.png', size: TEST_PNG.length },
        f.context,
        f.principal,
      ),
    ).rejects.toThrow('document_pii_forbidden');
    expect(f.storage.stage).not.toHaveBeenCalled();
    await expect(
      f.service.upload(
        12,
        { kind: 'other' },
        undefined,
        f.context,
        f.principal,
      ),
    ).rejects.toThrow('document_required');
  });
  it('durably stages original bytes, records upload and finalizes before availability', async () => {
    const f = fixture();
    const result = await f.service.upload(
      12,
      { kind: 'consent' },
      { buffer: TEST_PNG, originalname: 'signed.png', size: TEST_PNG.length },
      f.context,
      f.principal,
    );
    expect(f.storage.stage).toHaveBeenCalledWith(expect.any(String), TEST_PNG);
    expect(f.storage.finalize).toHaveBeenCalled();
    expect(result.state).toBe('available');
    expect(f.customers.append).toHaveBeenCalledWith(
      f.manager,
      12,
      'customer.document_uploaded',
      { fileId: f.file.documentFileId },
      f.context,
      expect.arrayContaining([
        expect.objectContaining({ field: 'originalName' }),
        expect.objectContaining({ field: 'kind', to: 'consent' }),
      ]),
    );
    expect(f.audit.append).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'customer.document_stored',
        details: { fileId: f.file.documentFileId },
      }),
      f.context,
      f.manager,
    );
  });
  it('requires an explicit company representative and keeps charter ownership at company level', async () => {
    const f = fixture();
    f.customer.customerType = 'company';
    await expect(
      f.service.upload(
        12,
        { kind: 'consent' },
        { buffer: TEST_PNG, originalname: 'signed.png', size: TEST_PNG.length },
        f.context,
        f.principal,
      ),
    ).rejects.toThrow('customer_representative_required');
    await expect(
      f.service.upload(
        12,
        { kind: 'charter', representativeId: 3 },
        {
          buffer: TEST_PNG,
          originalname: 'charter.png',
          size: TEST_PNG.length,
        },
        f.context,
        f.principal,
      ),
    ).rejects.toThrow('document_charter_context_invalid');
    await f.service.upload(
      12,
      { kind: 'charter' },
      { buffer: TEST_PNG, originalname: 'charter.png', size: TEST_PNG.length },
      f.context,
      f.principal,
    );
    expect(f.manager.create).toHaveBeenCalledWith(
      DocumentFileEntity,
      expect.objectContaining({ customerPersonId: null }),
    );
  });
  it('rejects personal charters and authority records rather than relabeling them', async () => {
    const f = fixture();
    for (const kind of ['charter', 'authority'] as const)
      await expect(
        f.service.upload(
          12,
          { kind },
          { buffer: TEST_PNG, originalname: 'file.png', size: TEST_PNG.length },
          f.context,
          f.principal,
        ),
      ).rejects.toThrow();
  });
  it('keeps failed storage pending and does not promote previously rejected files', async () => {
    const f = fixture();
    f.storage.finalize.mockRejectedValueOnce(new Error('storage offline'));
    await expect(
      f.service.finalize(12, f.file.documentFileId, f.context),
    ).rejects.toThrow('storage offline');
    expect(f.file.state).toBe('pending_storage');
    expect(f.audit.append).not.toHaveBeenCalled();
    f.file.state = 'rejected';
    expect(
      (await f.service.finalize(12, f.file.documentFileId, f.context)).state,
    ).toBe('rejected');
    expect(f.audit.append).not.toHaveBeenCalled();
  });
  it('never returns file bytes before a committed access fact or successful storage read', async () => {
    const f = fixture();
    await expect(
      f.service.download(12, f.file.documentFileId, f.context, f.principal),
    ).rejects.toThrow('document_not_available');
    f.file.state = 'available';
    const result = await f.service.download(
      12,
      f.file.documentFileId,
      f.context,
      f.principal,
    );
    expect(result.bytes).toEqual(TEST_PNG);
    f.customers.append.mockRejectedValue(new Error('audit failed'));
    await expect(
      f.service.download(12, f.file.documentFileId, f.context, f.principal),
    ).rejects.toThrow('audit failed');
    f.customers.append.mockClear();
    f.storage.load.mockRejectedValue(new Error('original missing'));
    await expect(
      f.service.download(12, f.file.documentFileId, f.context, f.principal),
    ).rejects.toThrow('original missing');
    expect(f.customers.append).not.toHaveBeenCalled();
  });
  it('generates a versioned encrypted contract consent snapshot without exposing private values', async () => {
    const f = fixture();
    const result = await f.service.generateConsent(12, undefined, f.context);
    expect(result.placeholder).toBe(false);
    expect(JSON.stringify(result)).not.toContain('AB12345');
    expect(f.privacy.encrypt).toHaveBeenCalledWith(
      expect.objectContaining({
        personName: '<Проверка> Иван Иванович',
        customerInn: f.customer.inn,
      }),
      `consent:12:${f.consent.customerConsentId}`,
    );
    expect(f.customers.append).toHaveBeenCalledWith(
      f.manager,
      12,
      'customer.consent_generated',
      { consentId: f.consent.customerConsentId },
      f.context,
    );
  });
  it('rejects missing subjects and incomplete identity before generating consent', async () => {
    const f = fixture();
    f.customer.customerType = 'company';
    await expect(
      f.service.generateConsent(12, undefined, f.context),
    ).rejects.toThrow('customer_representative_required');
    f.customerRepository.currentIdentity.mockResolvedValue(null as never);
    await expect(f.service.generateConsent(12, 3, f.context)).rejects.toThrow(
      'consent_data_incomplete',
    );
    f.customerRepository.currentIdentity.mockResolvedValue(f.identity);
    f.privacy.decrypt.mockReturnValue({ birthDate: '1990-01-01' } as never);
    await expect(f.service.generateConsent(12, 3, f.context)).rejects.toThrow(
      'consent_data_incomplete',
    );
  });
  it('escapes snapshot fields in the printable placeholder and audits preview access', async () => {
    const f = fixture();
    const html = await f.service.consentPreview(
      12,
      f.consent.customerConsentId,
      f.context,
    );
    expect(html).toContain('&lt;Проверка&gt;');
    expect(html).toContain('&lt;private&gt;');
    expect(html).not.toContain('<private>');
    expect(html).toContain('ВРЕМЕННЫЙ ШАБЛОН');
    f.customers.append.mockRejectedValue(new Error('audit unavailable'));
    await expect(
      f.service.consentPreview(12, f.consent.customerConsentId, f.context),
    ).rejects.toThrow('audit unavailable');
  });
  it('attaches only an available signed file for the exact consent subject and is idempotent', async () => {
    const f = fixture();
    await expect(
      f.service.attachSigned(
        12,
        f.consent.customerConsentId,
        f.file.documentFileId,
        f.context,
      ),
    ).rejects.toThrow('consent_attachment_invalid');
    f.file.state = 'available';
    f.file.customerPersonId = 99;
    await expect(
      f.service.attachSigned(
        12,
        f.consent.customerConsentId,
        f.file.documentFileId,
        f.context,
      ),
    ).rejects.toThrow('consent_attachment_invalid');
    f.file.customerPersonId = 3;
    const result = await f.service.attachSigned(
      12,
      f.consent.customerConsentId,
      f.file.documentFileId,
      f.context,
    );
    expect(result.state).toBe('signed_uploaded');
    f.customers.append.mockClear();
    await f.service.attachSigned(
      12,
      f.consent.customerConsentId,
      f.file.documentFileId,
      f.context,
    );
    expect(f.customers.append).not.toHaveBeenCalled();
    f.consent.signedFileId = randomUUID();
    await expect(
      f.service.attachSigned(
        12,
        f.consent.customerConsentId,
        f.file.documentFileId,
        f.context,
      ),
    ).rejects.toThrow('consent_already_attached');
  });
});
