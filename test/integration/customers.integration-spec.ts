import { CustomerPolicy } from '../../src/authorization/policy/customer.policy.js';
import { CountryEntity } from '../../src/customers/entity/country.entity.js';
import { CustomerWalletEntity } from '../../src/customers/entity/customer-wallet.entity.js';
import { CustomerAuditSnapshotEntity } from '../../src/customers/entity/customer-audit-snapshot.entity.js';
import { CustomerHistoryService } from '../../src/customers/service/customer-history.service.js';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CustomerDocumentsService } from '../../src/documents/service/customer-documents.service.js';
import { DocumentStorageService } from '../../src/documents/service/document-storage.service.js';
import { DocumentRepository } from '../../src/documents/repository/document.repository.js';
import { DocumentFileEntity } from '../../src/documents/entity/document-file.entity.js';
import { CapabilityCheckerService } from '../../src/authorization/service/capability-checker.service.js';
import type { AuthPrincipal } from '../../src/auth/auth.types.js';
import { TEST_PNG } from '../fixtures/document.fixture.js';
import { randomUUID } from 'node:crypto';
import { plainToInstance } from 'class-transformer';
import { DataSource } from 'typeorm';
import {
  startPostgresTestContainer,
  type StartedTestDatabase,
} from '../database/postgres-test-container.js';
import { createTestDataSource } from '../database/test-data-source.js';
import { createTestUser } from '../fixtures/user.fixture.js';
import { resetAuthDatabase } from '../database/reset-auth-database.js';
import { AuditWriter } from '../../src/audit/service/audit-writer.service.js';
import { AuditContextFactory } from '../../src/audit/service/audit-context.factory.js';
import { AuditRepository } from '../../src/audit/repository/audit.repository.js';
import { AuditEventRegistry } from '../../src/audit/audit-event.registry.js';
import { CUSTOMER_AUDIT_DEFINITIONS } from '../../src/customers/audit/customer-audit.definitions.js';
import { CustomersService } from '../../src/customers/service/customers.service.js';
import { CustomerPrivacyService } from '../../src/customers/service/customer-privacy.service.js';
import { CustomerRepository } from '../../src/customers/repository/customer.repository.js';
import {
  CreateCustomerDto,
  ListCustomersDto,
  type CustomerIdentityInputDto,
} from '../../src/customers/dto/customer-input.dto.js';
import { CustomerEntity } from '../../src/customers/entity/customer.entity.js';
import { CustomerPersonEntity } from '../../src/customers/entity/customer-person.entity.js';
import { CustomerNoteEntity } from '../../src/customers/entity/customer-note.entity.js';
import { CustomerReviewEntity } from '../../src/customers/entity/customer-review.entity.js';
import { CustomerIdentityDocumentEntity } from '../../src/customers/entity/customer-identity-document.entity.js';
import { AuditEventEntity } from '../../src/audit/entity/audit-event.entity.js';
import type { UserAuditContext } from '../../src/audit/audit.types.js';

describe('persisted customer management', () => {
  let database: StartedTestDatabase,
    source: DataSource,
    service: CustomersService,
    context: UserAuditContext;
  const privacy = new CustomerPrivacyService({
    encryptionKeys: ['synthetic-customer-encryption-key-for-tests-only'],
  });
  beforeAll(async () => {
    database = await startPostgresTestContainer();
    source = createTestDataSource(database.getConnectionUri());
    await source.initialize();
    await source.runMigrations();
    service = new CustomersService(
      source,
      new CustomerRepository(source),
      new CustomerHistoryService(
        source,
        new CustomerRepository(source),
        privacy,
        new AuditWriter(
          new AuditEventRegistry(CUSTOMER_AUDIT_DEFINITIONS),
          new AuditRepository(),
        ),
      ),
      privacy,
    );
  });
  beforeEach(async () => {
    await resetAuthDatabase(source);
    const user = await createTestUser(source, { roleCode: 'administrator' });
    context = new AuditContextFactory().fromUser(
      { userId: user.userId, sessionUuid: randomUUID() },
      randomUUID(),
    );
  });
  afterAll(async () => {
    await source?.destroy();
    await database?.stop();
  });
  const input = (extra: Partial<CreateCustomerDto> = {}) =>
    plainToInstance(CreateCustomerDto, {
      customerType: 'individual',
      firstName: 'Иван',
      middleName: 'Иванович',
      lastName: 'Проверяемый',
      email: 'Customer@Example.com',
      phone: '+79001234567',
      telegram: '@customer_test',
      inn: '123456789012',
      ...extra,
    });
  const company = () =>
    input({
      customerType: 'company',
      companyName: 'ООО Проверка',
      shortName: 'Проверка',
      inn: '1234567890',
      kpp: '012345678',
      ogrn: '0123456789012',
      legalAddress: 'Москва',
      registrationPlace: 'Москва',
    });
  const identity = (version: number): CustomerIdentityInputDto => ({
    version,
    documentTypeId: 1,
    birthDate: '1990-01-02',
    citizenship: 'Казахстан',
    address: 'Синтетический адрес',
    number: 'AB-12345',
    issuedAt: '2020-01-01',
    issuedBy: 'Test Authority',
    issuingCountry: 'Казахстан',
    expiresAt: '2099-01-01',
  });

  it('filters unavailable country references without rewriting stored legacy identities', async () => {
    const country = await source.manager.findOneByOrFail(CountryEntity, {
      code: 'BY',
    });
    const card = await service.create(
        input({ phone: '+375 (29) 123-45-67' }),
        context,
      ),
      person = card.persons[0]!;
    await service.updateIdentity(
      card.customerId,
      person.customerPersonId,
      Object.assign(identity(person.version), {
        citizenship: 'Ранее введённая страна',
        issuingCountry: 'Киргизская Республика',
      }),
      context,
    );
    try {
      await source.manager.update(
        CountryEntity,
        { countryId: country.countryId },
        { enabled: false },
      );
      expect(
        (await service.configuration()).countries.some(
          (row) => row.code === 'BY',
        ),
      ).toBe(false);
      await source.manager.update(
        CountryEntity,
        { countryId: country.countryId },
        { enabled: true, deletedAt: new Date() },
      );
      expect(
        (await service.configuration()).countries.some(
          (row) => row.code === 'BY',
        ),
      ).toBe(false);
      expect((await service.get(card.customerId)).phone).toBe('+375291234567');
      expect(
        await service.reveal(card.customerId, person.customerPersonId, context),
      ).toMatchObject({
        citizenship: 'Ранее введённая страна',
        issuingCountry: 'Киргизская Республика',
      });
    } finally {
      await source.manager.update(
        CountryEntity,
        { countryId: country.countryId },
        { enabled: true, deletedAt: null },
      );
    }
  });
  it('rejects a mismatched specimen before replacing an identity revision or writing audit', async () => {
    const card = await service.create(input(), context),
      person = card.persons[0]!;
    await service.updateIdentity(
      card.customerId,
      person.customerPersonId,
      identity(person.version),
      context,
    );
    const current = (await service.get(card.customerId)).persons[0]!;
    const before = await source.manager.countBy(AuditEventEntity, {
      resourceId: String(card.customerId),
      action: 'customer.identity_document_updated',
    });
    await expect(
      service.updateIdentity(
        card.customerId,
        person.customerPersonId,
        Object.assign(identity(current.version), {
          formatCode: 'ru-internal-v1',
          series: '4512',
          number: '123456',
          departmentCode: '770-001',
        }),
        context,
      ),
    ).rejects.toMatchObject({ code: 'customer_document_format_invalid' });
    expect(
      await source.manager.countBy(CustomerIdentityDocumentEntity, {
        customerId: card.customerId,
      }),
    ).toBe(1);
    expect(
      await source.manager.countBy(AuditEventEntity, {
        resourceId: String(card.customerId),
        action: 'customer.identity_document_updated',
      }),
    ).toBe(before);
    expect(
      (await service.identity(card.customerId, person.customerPersonId))
        ?.revision,
    ).toBe(1);
  });
  it('keeps a grandfathered phone byte-for-byte and audits only the actually edited fields', async () => {
    const card = await service.create(input(), context),
      phone = '8 (999) 123-45-67';
    await source.manager.update(
      CustomerEntity,
      { customerId: card.customerId },
      { phone },
    );
    await service.update(
      card.customerId,
      { version: card.version, telegram: '@new_contact' },
      context,
    );
    expect((await service.get(card.customerId)).phone).toBe(phone);
    const event = await source.manager.findOneByOrFail(AuditEventEntity, {
      resourceId: String(card.customerId),
      action: 'customer.updated',
    });
    expect(event.details).toMatchObject({ changedFields: ['telegram'] });
  });
  it('commits a real card, required persona and safe audit fact together', async () => {
    const result = await service.create(input(), context);
    expect(result.customerId).toBeGreaterThan(0);
    expect(result.email).toBe('customer@example.com');
    expect(result.persons[0]).toMatchObject({
      middleName: 'Иванович',
      personRole: 'individual',
    });
    expect(result.statistics).toEqual({
      available: false,
      turnoverRub: null,
      operationCount: null,
    });
    const events = await source.manager.find(AuditEventEntity);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      resourceType: 'customer',
      actorUserId: context.userId,
      effectiveUserId: context.effectiveUserId,
    });
    expect(JSON.stringify(events)).not.toContain('Customer@');
    expect(JSON.stringify(events)).not.toContain('Иванович');
  });

  it('reserves case-insensitive emails under concurrent creation and soft deletion', async () => {
    const results = await Promise.allSettled([
      service.create(input(), context),
      service.create(input({ email: 'customer@example.com' }), context),
    ]);
    expect(results.filter((row) => row.status === 'fulfilled')).toHaveLength(1);
    expect(await source.manager.count(CustomerEntity)).toBe(1);
    const card = await source.manager.findOneByOrFail(CustomerEntity, {
      email: 'customer@example.com',
    });
    await source.manager.softDelete(CustomerEntity, card.customerId);
    await expect(service.create(input(), context)).rejects.toMatchObject({
      code: 'customer_email_exists',
    });
    await expect(service.get(card.customerId)).rejects.toThrow(
      'customer_not_found',
    );
  });

  it('persists safe before/after card changes transactionally without copying contacts into audit', async () => {
    const card = await service.create(company(), context);
    await service.update(
      card.customerId,
      {
        version: card.version,
        companyName: 'ООО Новое название',
        email: 'changed-private@example.com',
      },
      context,
    );
    const events = await source.manager.findBy(AuditEventEntity, {
      resourceId: String(card.customerId),
      action: 'customer.updated',
    });
    expect(events).toHaveLength(1);
    expect(events[0]!.payloadVersion).toBe(2);
    expect(events[0]!.details).toEqual(
      expect.objectContaining({
        changedFields: ['email', 'companyName'],
        changes: [
          {
            field: 'companyName',
            from: card.companyName,
            to: 'ООО Новое название',
          },
        ],
      }),
    );
    expect(JSON.stringify(events)).not.toContain('changed-private@example.com');
    const history = new CustomerHistoryService(
      source,
      new CustomerRepository(source),
      privacy,
      new AuditWriter(
        new AuditEventRegistry(CUSTOMER_AUDIT_DEFINITIONS),
        new AuditRepository(),
      ),
    );
    const revealed = await history.reveal(
      card.customerId,
      events[0]!.eventId,
      context,
    );
    expect(revealed.changes).toContainEqual({
      field: 'email',
      from: card.email,
      to: 'changed-private@example.com',
    });
    const snapshot = await source
      .getRepository(CustomerAuditSnapshotEntity)
      .createQueryBuilder('snapshot')
      .addSelect('snapshot.encryptedChanges')
      .where('snapshot.customer_id=:id', { id: card.customerId })
      .getMany();
    expect(snapshot).toHaveLength(2);
    expect(JSON.stringify(snapshot)).not.toContain(
      'changed-private@example.com',
    );
    const other = await service.create(input(), context);
    await expect(
      history.reveal(other.customerId, events[0]!.eventId, context),
    ).rejects.toThrow('customer_history_not_found');
    expect(
      await source.manager.countBy(AuditEventEntity, {
        action: 'customer.audit_changes_viewed',
      }),
    ).toBe(1);
  });

  it('searches persisted names and contacts and escapes wildcard input', async () => {
    await service.create(input(), context);
    for (const search of [
      'Иванович',
      '123456789012',
      '9001234567',
      'CUSTOMER@EXAMPLE',
      'customer_test',
    ])
      expect(
        (await service.list(plainToInstance(ListCustomersDto, { search })))
          .total,
      ).toBe(1);
    expect(
      (await service.list(plainToInstance(ListCustomersDto, { search: '%' })))
        .total,
    ).toBe(0);
    expect(
      (
        await service.list(
          plainToInstance(ListCustomersDto, { type: 'company' }),
        )
      ).total,
    ).toBe(0);
  });

  it('preserves customer and person IDs across personal type changes and rejects company conversion', async () => {
    const card = await service.create(input(), context);
    const updated = await service.update(
      card.customerId,
      {
        version: 1,
        customerType: 'entrepreneur',
        ogrnip: '012345678901234',
        registeredAddress: 'Москва',
      },
      context,
    );
    expect(updated.customerId).toBe(card.customerId);
    expect(updated.persons[0]!.customerPersonId).toBe(
      card.persons[0]!.customerPersonId,
    );
    expect(updated.ogrnip).toBe('012345678901234');
    const self = await service.update(
      card.customerId,
      { version: 2, customerType: 'self_employed' },
      context,
    );
    expect(self.ogrnip).toBeNull();
    await expect(
      service.update(
        card.customerId,
        {
          version: 3,
          customerType: 'company',
          companyName: 'Компания',
          kpp: '123456789',
          ogrn: '1234567890123',
          inn: '1234567890',
          legalAddress: 'Москва',
          registrationPlace: 'Москва',
        },
        context,
      ),
    ).rejects.toThrow('customer_type_transition_invalid');
  });

  it('serializes concurrent changes and rejects stale versions', async () => {
    const card = await service.create(input(), context);
    const results = await Promise.allSettled([
      service.update(
        card.customerId,
        { version: 1, phone: '+79001111111' },
        context,
      ),
      service.update(
        card.customerId,
        { version: 1, phone: '+79002222222' },
        context,
      ),
    ]);
    expect(results.filter((row) => row.status === 'fulfilled')).toHaveLength(1);
    expect((await service.get(card.customerId)).version).toBe(2);
  });

  it('keeps representatives separate and rejects nested IDs owned by another company', async () => {
    const a = await service.create(company(), context),
      b = await service.create(companyWithEmail(), context);
    const person = await service.addRepresentative(
      a.customerId,
      {
        firstName: 'Анна',
        middleName: 'Петровна',
        lastName: 'Первая',
        position: 'Директор',
        authority: 'Устав',
      },
      context,
    );
    const other = await service.addRepresentative(
      a.customerId,
      {
        firstName: 'Олег',
        middleName: 'Иванович',
        lastName: 'Второй',
        position: 'Менеджер',
        authority: 'Доверенность',
      },
      context,
    );
    expect((await service.get(a.customerId)).persons).toHaveLength(2);
    await expect(
      service.updateRepresentative(
        b.customerId,
        person.customerPersonId,
        {
          version: 1,
          firstName: 'А',
          middleName: 'Б',
          lastName: 'В',
          position: 'Директор',
          authority: 'Устав',
        },
        context,
      ),
    ).rejects.toThrow('customer_person_not_found');
    expect(
      (await service.get(a.customerId)).persons.map(
        (row) => row.customerPersonId,
      ),
    ).toEqual([person.customerPersonId, other.customerPersonId]);
  });
  function companyWithEmail() {
    return Object.assign(company(), { email: 'second@example.com' });
  }

  it('encrypts identity revisions and reveals only after a committed access event', async () => {
    const card = await service.create(input(), context),
      person = card.persons[0]!;
    const saved = await service.updateIdentity(
      card.customerId,
      person.customerPersonId,
      identity(person.version),
      context,
    );
    expect(saved.numberMask).toBe('•••• 45');
    expect(JSON.stringify(saved)).not.toContain('AB-12345');
    expect(JSON.stringify(await service.get(card.customerId))).not.toContain(
      'encryptedDetails',
    );
    const stored = await source.manager.findOneByOrFail(
      CustomerIdentityDocumentEntity,
      { customerIdentityDocumentId: saved.customerIdentityDocumentId },
    );
    expect(stored.encryptedDetails).not.toContain('AB-12345');
    expect(
      (
        await source.manager.findOneByOrFail(CustomerPersonEntity, {
          customerPersonId: person.customerPersonId,
        })
      ).firstName,
    ).toBe('Иван');
    expect(
      (
        await service.list(
          plainToInstance(ListCustomersDto, { search: 'Проверяемый' }),
        )
      ).total,
    ).toBe(1);
    expect(
      (
        await service.list(
          plainToInstance(ListCustomersDto, { search: 'AB-12345' }),
        )
      ).total,
    ).toBe(0);

    expect(
      (await service.reveal(card.customerId, person.customerPersonId, context))
        .number,
    ).toBe('AB-12345');
    expect(
      await source.manager.countBy(AuditEventEntity, {
        action: 'customer.pii_viewed',
      }),
    ).toBe(1);
    const current = (await service.get(card.customerId)).persons[0]!;
    await service.updateIdentity(
      card.customerId,
      person.customerPersonId,
      Object.assign(identity(current.version), { number: 'NEW-001' }),
      context,
    );
    expect(
      await source.manager.countBy(CustomerIdentityDocumentEntity, {
        customerPersonId: person.customerPersonId,
      }),
    ).toBe(2);
    expect(
      (await service.identity(card.customerId, person.customerPersonId))
        ?.revision,
    ).toBe(2);
  });

  it('invalidates reviewed identity versions and does not turn questionnaire answers into KYC', async () => {
    const card = await service.create(input(), context),
      person = card.persons[0]!;
    await service.updateIdentity(
      card.customerId,
      person.customerPersonId,
      identity(person.version),
      context,
    );
    await service.review(
      card.customerId,
      {
        version: 1,
        kind: 'identity_document',
        state: 'passed',
        personId: person.customerPersonId,
        evidence: 'Проверен оригинал документа',
      },
      context,
    );
    expect(
      (await service.readiness(card.customerId)).checks.find(
        (row) => row.code === 'identity_document',
      )?.passed,
    ).toBe(true);
    await service.questionnaire(
      card.customerId,
      {
        version: 1,
        activityDescription: 'Работа',
        purchasePurpose: 'Накопления',
        salePurpose: 'Расходы',
      },
      context,
    );
    expect(
      (await service.readiness(card.customerId)).checks.find(
        (row) => row.code === 'kyc',
      )?.passed,
    ).toBe(false);
    const now = (await service.get(card.customerId)).persons[0]!;
    await service.updateIdentity(
      card.customerId,
      person.customerPersonId,
      Object.assign(identity(now.version), { number: 'Updated-2' }),
      context,
    );
    expect(
      (await service.readiness(card.customerId)).checks.find(
        (row) => row.code === 'identity_document',
      )?.passed,
    ).toBe(false);
  });

  it('stores company bank zeros, enforces uniqueness, and rejects non-company accounts', async () => {
    const card = await service.create(company(), context),
      account = {
        bank: 'Проверочный банк',
        bik: '012345678',
        accountNumber: '00000000000000000001',
        correspondentAccount: '00000000000000000002',
      };
    expect(
      (await service.bankAccount(card.customerId, account, context))
        .accountNumber,
    ).toBe(account.accountNumber);
    await expect(
      service.bankAccount(card.customerId, account, context),
    ).rejects.toThrow('customer_bank_account_exists');
    const person = await service.create(
      input({ email: 'person@example.com' }),
      context,
    );
    await expect(
      service.bankAccount(person.customerId, account, context),
    ).rejects.toThrow('customer_company_required');
  });

  it('adds append-only authored notes and page cursors without putting text into audit', async () => {
    const card = await service.create(input(), context);
    for (const text of ['Первая', 'Вторая', 'Третья'])
      await service.addNote(card.customerId, text, context);
    const first = await service.notes(card.customerId, { limit: 2 });
    expect(first.items).toHaveLength(2);
    expect(first.items[0]!.authorDisplayName).toBeTruthy();
    expect(first.items[0]!.createdBy).toBe(context.userId);
    expect(first.nextCursor).not.toBeNull();
    const next = await service.notes(card.customerId, {
      limit: 2,
      cursor: first.nextCursor!,
    });
    expect(next.items).toHaveLength(1);
    expect(
      new Set([...first.items, ...next.items].map((row) => row.customerNoteId))
        .size,
    ).toBe(3);
    expect(
      JSON.stringify(
        await source.manager.findBy(AuditEventEntity, {
          action: 'customer.note_added',
        }),
      ),
    ).not.toContain('Первая');
  });

  it('soft-deletes wallets, excludes them from readiness and permits re-adding a retired address', async () => {
    const card = await service.create(input(), context);
    const values = {
      network: 'ERC20' as const,
      address: '0xAB00000000000000000000000000000000000001',
      label: 'Основной',
    };
    const wallet = await service.addWallet(card.customerId, values, context);
    await expect(
      service.addWallet(
        card.customerId,
        { ...values, address: values.address.toLowerCase() },
        context,
      ),
    ).rejects.toThrow('customer_wallet_exists');
    expect(
      (await service.readiness(card.customerId)).checks.find(
        (check) => check.code === 'wallet',
      )!.passed,
    ).toBe(true);
    await service.deleteWallet(
      card.customerId,
      wallet.customerWalletId,
      wallet.version,
      context,
    );
    expect((await service.get(card.customerId)).wallets).toHaveLength(0);
    expect(
      (await service.readiness(card.customerId)).checks.find(
        (check) => check.code === 'wallet',
      )!.passed,
    ).toBe(false);
    const retained = await source.getRepository(CustomerWalletEntity).findOne({
      where: { customerWalletId: wallet.customerWalletId },
      withDeleted: true,
    });
    expect(retained!.deletedAt).toBeInstanceOf(Date);
    const replacement = await service.addWallet(
      card.customerId,
      values,
      context,
    );
    expect(replacement.customerWalletId).not.toBe(wallet.customerWalletId);
    expect(
      await source.manager.countBy(AuditEventEntity, {
        action: 'customer.wallet_deleted',
      }),
    ).toBe(1);
  });

  it('rolls back mutations and discloses no private data when the actual audit INSERT fails', async () => {
    const card = await service.create(input(), context),
      person = card.persons[0]!;
    await service.updateIdentity(
      card.customerId,
      person.customerPersonId,
      identity(person.version),
      context,
    );
    const createdEvent = await source.manager.findOneByOrFail(
      AuditEventEntity,
      { resourceId: String(card.customerId), action: 'customer.created' },
    );
    await source.query(
      `CREATE FUNCTION audit.reject_customer_test() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.resource_type='customer' THEN RAISE EXCEPTION 'test audit insert failure'; END IF; RETURN NEW; END $$; CREATE TRIGGER trg_customer_test_reject BEFORE INSERT ON audit.event FOR EACH ROW EXECUTE FUNCTION audit.reject_customer_test()`,
    );
    try {
      await expect(
        service.addNote(card.customerId, 'Нельзя сохранить', context),
      ).rejects.toThrow('test audit insert failure');
      expect(await source.manager.count(CustomerNoteEntity)).toBe(0);
      const history = new CustomerHistoryService(
        source,
        new CustomerRepository(source),
        privacy,
        new AuditWriter(
          new AuditEventRegistry(CUSTOMER_AUDIT_DEFINITIONS),
          new AuditRepository(),
        ),
      );
      await expect(
        history.reveal(card.customerId, createdEvent.eventId, context),
      ).rejects.toThrow('test audit insert failure');

      await expect(
        service.update(
          card.customerId,
          { version: card.version, phone: '+79009999999' },
          context,
        ),
      ).rejects.toThrow('test audit insert failure');
      expect((await service.get(card.customerId)).phone).toBe(card.phone);
      expect((await service.get(card.customerId)).version).toBe(card.version);

      await expect(
        service.reveal(card.customerId, person.customerPersonId, context),
      ).rejects.toThrow('test audit insert failure');
    } finally {
      await source.query(
        'DROP TRIGGER trg_customer_test_reject ON audit.event; DROP FUNCTION audit.reject_customer_test()',
      );
    }
  });

  it('enforces deferred persona cardinality and immutable runtime columns in PostgreSQL', async () => {
    const card = await service.create(input(), context);
    await service.addNote(card.customerId, 'Сохранить', context);
    await expect(
      source.transaction(async (manager) => {
        await manager
          .getRepository(CustomerPersonEntity)
          .softDelete(card.persons[0]!.customerPersonId);
      }),
    ).rejects.toThrow('Customer/person type mismatch');
    await expect(
      source.transaction(async (manager) => {
        await manager.query('SET LOCAL ROLE flcapital_runtime');
        await manager.query("UPDATE crm.customer_note SET text='tampered'");
      }),
    ).rejects.toThrow('permission denied');
    await expect(
      source.transaction(async (manager) => {
        await manager.query('SET LOCAL ROLE flcapital_runtime');
        await manager.query('DELETE FROM crm.customer WHERE false');
      }),
    ).rejects.toThrow('permission denied');
    expect(await source.manager.count(CustomerReviewEntity)).toBe(0);
  });
  it('recovers a finalized original after a real storage-audit INSERT failure and denies download if its access audit fails', async () => {
    const directory = await mkdtemp(
      join(tmpdir(), 'customer-atomic-document-'),
    );
    const config = {
      storagePath: directory,
    };
    const audit = new AuditWriter(
      new AuditEventRegistry(CUSTOMER_AUDIT_DEFINITIONS),
      new AuditRepository(),
    );
    const documents = () =>
      new CustomerDocumentsService(
        service,
        source,
        new CustomerRepository(source),
        new DocumentRepository(source),
        new DocumentStorageService(config),
        privacy,
        new CapabilityCheckerService(),
        audit,
        new CustomerPolicy(new CapabilityCheckerService()),
      );
    const principal: AuthPrincipal = {
      userId: context.userId,
      email: 'synthetic@example.com',
      role: { roleId: 1, code: 'administrator', name: 'Administrator' },
      sessionUuid: randomUUID(),
      authenticationMethods: ['pwd', 'mfa'],
      mfaEnrollmentRequired: false,
    };
    const reject = async (action: string) =>
      source.query(
        `CREATE FUNCTION audit.reject_document_test() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.action='${action}' THEN RAISE EXCEPTION 'synthetic audit failure'; END IF; RETURN NEW; END $$; CREATE TRIGGER trg_document_test_reject BEFORE INSERT ON audit.event FOR EACH ROW EXECUTE FUNCTION audit.reject_document_test()`,
      );
    const remove = async () =>
      source.query(
        'DROP TRIGGER IF EXISTS trg_document_test_reject ON audit.event; DROP FUNCTION IF EXISTS audit.reject_document_test()',
      );
    try {
      const customer = await service.create(input(), context);
      await reject('customer.document_stored');
      await expect(
        documents().upload(
          customer.customerId,
          { kind: 'consent' },
          {
            buffer: TEST_PNG,
            size: TEST_PNG.length,
            originalname: 'signed.png',
          },
          context,
          principal,
        ),
      ).rejects.toThrow('synthetic audit failure');
      const row = await source.manager.findOneByOrFail(DocumentFileEntity, {
        customerId: customer.customerId,
      });
      expect(row.state).toBe('pending_storage');
      expect(
        await new DocumentStorageService(config).load(
          row.storageKey,
          row.sha256,
          true,
        ),
      ).toEqual(TEST_PNG);
      await remove();
      const recovered = await documents().finalize(
        customer.customerId,
        row.documentFileId,
        context,
      );
      expect(recovered.state).toBe('available');
      expect(
        await source.manager.countBy(AuditEventEntity, {
          action: 'customer.document_stored',
        }),
      ).toBe(1);
      await reject('customer.document_downloaded');
      await expect(
        documents().download(
          customer.customerId,
          row.documentFileId,
          context,
          principal,
        ),
      ).rejects.toThrow('synthetic audit failure');
      expect(
        await source.manager.countBy(AuditEventEntity, {
          action: 'customer.document_downloaded',
        }),
      ).toBe(0);
      await remove();
      expect(
        (
          await documents().download(
            customer.customerId,
            row.documentFileId,
            context,
            principal,
          )
        ).bytes,
      ).toEqual(TEST_PNG);
    } finally {
      await remove();
      await rm(directory, { recursive: true, force: true });
    }
  });
  it('pages notes with opposing ID/microsecond order within the same cursor millisecond without omissions', async () => {
    const customer = await service.create(input(), context);
    const first = await service.addNote(customer.customerId, 'Первый', context);
    const second = await service.addNote(
      customer.customerId,
      'Второй',
      context,
    );
    await source.query(
      `UPDATE crm.customer_note SET created_at=CASE WHEN customer_note_id=$1 THEN '2026-11-22T09:00:00.000900Z'::timestamptz ELSE '2026-11-22T09:00:00.000100Z'::timestamptz END WHERE customer_id=$2`,
      [first.customerNoteId, customer.customerId],
    );
    const page = await service.notes(customer.customerId, { limit: 1 });
    expect(page.items[0]!.customerNoteId).toBe(second.customerNoteId);
    const next = await service.notes(customer.customerId, {
      limit: 1,
      cursor: page.nextCursor!,
    });
    expect(next.items[0]!.customerNoteId).toBe(first.customerNoteId);
    expect(next.nextCursor).toBeNull();
  });
  it('renames already-applied file lifecycle metadata without changing data or runtime column grants', async () => {
    const customer = await service.create(input(), context),
      person = customer.persons[0]!;
    await source.query(
      `INSERT INTO crm.document_file(customer_id,customer_person_id,kind,original_name,storage_key,mime_type,size_bytes,sha256,state,storage_error,created_by) VALUES($1,$2,'consent','pending.png',$3,'image/png',1,$4,'pending_storage','Interrupted write',$5),($1,$2,'consent','rejected.png',$6,'image/png',1,$4,'rejected','Historical rejection',$5)`,
      [
        customer.customerId,
        person.customerPersonId,
        randomUUID(),
        'a'.repeat(64),
        context.userId,
        randomUUID(),
      ],
    );
    while (true) {
      const latest = await source.query<Array<{ name: string }>>(
        'SELECT name FROM migrations ORDER BY id DESC LIMIT 1',
      );
      await source.undoLastMigration();
      if (latest[0]!.name === 'UseDocumentStorageLifecycle1795392000000') break;
    }
    try {
      expect(
        await source.query(
          `SELECT state::text AS state,scan_message FROM crm.document_file ORDER BY original_name`,
        ),
      ).toEqual([
        { state: 'pending_scan', scan_message: 'Interrupted write' },
        { state: 'rejected', scan_message: 'Historical rejection' },
      ]);
    } finally {
      await source.runMigrations();
    }
    expect(
      await source.query(
        `SELECT state::text AS state,storage_error FROM crm.document_file ORDER BY original_name`,
      ),
    ).toEqual([
      { state: 'pending_storage', storage_error: 'Interrupted write' },
      { state: 'rejected', storage_error: 'Historical rejection' },
    ]);
    expect(
      await source.query(
        `SELECT has_column_privilege('flcapital_runtime','crm.document_file','storage_error','UPDATE') allowed`,
      ),
    ).toEqual([{ allowed: true }]);
  });
});
