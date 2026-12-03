import { CustomerCompanyCheckEntity } from '../../company-checks/entity/customer-company-check.entity.js';
import { CompanyCheckError } from '../../company-checks/company-checks.errors.js';
import { CountryEntity } from '../entity/country.entity.js';
import { IdentityDocumentTypeEntity } from '../entity/identity-document-type.entity.js';
import { persistWithConstraints } from '../../database/postgres-error.js';
import { CustomerError } from '../customers.errors.js';
import { CustomerWalletVerificationEntity } from '../entity/customer-wallet-verification.entity.js';
import { Injectable } from '@nestjs/common';
import { DataSource, In, IsNull, Not, type EntityManager } from 'typeorm';
import { CustomerEntity } from '../entity/customer.entity.js';
import { CustomerPersonEntity } from '../entity/customer-person.entity.js';
import { CustomerIdentityDocumentEntity } from '../entity/customer-identity-document.entity.js';
import { CustomerReviewEntity } from '../entity/customer-review.entity.js';
import { CustomerBankAccountEntity } from '../entity/customer-bank-account.entity.js';
import { CustomerQuestionnaireEntity } from '../entity/customer-questionnaire.entity.js';
import { CustomerWalletEntity } from '../entity/customer-wallet.entity.js';
import { CustomerConsentEntity } from '../entity/customer-consent.entity.js';
import { CustomerNoteEntity } from '../entity/customer-note.entity.js';
import { DocumentFileEntity } from '../../documents/entity/document-file.entity.js';
import { ListCustomersDto } from '../dto/customer-input.dto.js';
import { UserEntity } from '../../users/entity/user.entity.js';

@Injectable()
export class CustomerRepository {
  constructor(private readonly source: DataSource) {}
  async requireCompanyCheckEvidenceForReview(
    customer: CustomerEntity,
    checkId: number,
    manager: EntityManager,
  ): Promise<void> {
    const row = await manager.findOne(CustomerCompanyCheckEntity, {
      select: { customerCompanyCheckId: true },
      where: {
        customerId: customer.customerId,
        customerCompanyCheckId: checkId,
        customerVersion: customer.version,
        state: In(['completed', 'partial']),
        encryptedReport: Not(IsNull()),
      },
    });
    if (!row)
      throw new CompanyCheckError('company_check_source_stale', [
        { field: 'sourceCompanyCheckId', code: 'invalid' },
      ]);
  }
  async configurationReferences() {
    const [countries, types] = await Promise.all([
      this.source.manager.find(CountryEntity, {
        where: { enabled: true },
        order: { name: 'ASC' },
      }),
      this.source.manager.find(IdentityDocumentTypeEntity, {
        where: { enabled: true },
        order: { identityDocumentTypeId: 'ASC' },
      }),
    ]);
    return { countries, types };
  }
  saveCustomer(
    manager: EntityManager,
    customer: CustomerEntity,
  ): Promise<CustomerEntity> {
    return persistWithConstraints(() => manager.save(customer), {
      uq_customer_email: () => new CustomerError('customer_email_exists'),
    });
  }
  saveBankAccount(
    manager: EntityManager,
    account: CustomerBankAccountEntity,
  ): Promise<CustomerBankAccountEntity> {
    return persistWithConstraints(() => manager.save(account), {
      customer_bank_account_customer_id_account_number_key: () =>
        new CustomerError('customer_bank_account_exists'),
    });
  }
  saveWallet(
    manager: EntityManager,
    wallet: CustomerWalletEntity,
  ): Promise<CustomerWalletEntity> {
    return persistWithConstraints(() => manager.save(wallet), {
      uq_customer_wallet_active: () =>
        new CustomerError('customer_wallet_exists'),
    });
  }
  async requireCustomer(
    id: number,
    manager = this.source.manager,
    lock = false,
  ): Promise<CustomerEntity> {
    const row = await manager.getRepository(CustomerEntity).findOne({
      where: { customerId: id },
      ...(lock ? { lock: { mode: 'pessimistic_write' as const } } : {}),
    });
    if (!row) throw new CustomerError('customer_not_found');
    return row;
  }
  async requirePerson(
    customerId: number,
    id: number,
    manager = this.source.manager,
  ): Promise<CustomerPersonEntity> {
    const row = await manager.findOneBy(CustomerPersonEntity, {
      customerId,
      customerPersonId: id,
    });
    if (!row) throw new CustomerError('customer_person_not_found');
    return row;
  }
  persons(
    customerId: number,
    manager = this.source.manager,
  ): Promise<CustomerPersonEntity[]> {
    return manager.find(CustomerPersonEntity, {
      where: { customerId },
      order: { customerPersonId: 'ASC' },
    });
  }
  async directory(input: ListCustomersDto) {
    const query = this.source
      .getRepository(CustomerEntity)
      .createQueryBuilder('customer');
    const display = `COALESCE(customer.company_name,(SELECT concat_ws(' ',person.last_name,person.first_name,person.middle_name) FROM crm.customer_person person WHERE person.customer_id=customer.customer_id AND person.person_role='individual' AND person.deleted_at IS NULL LIMIT 1),'')`;
    if (input.type)
      query.andWhere('customer.customer_type=:type', { type: input.type });
    if (input.search?.trim()) {
      const normalizedSearch = /^[+0-9 ()-]+$/u.test(input.search.trim())
        ? input.search.replace(/[^0-9]/gu, '')
        : input.search.trim();
      const needle = normalizedSearch.replace(/[\\%_]/gu, '\\$&');
      query.andWhere(
        `concat_ws(' ',${display},customer.inn,customer.phone,regexp_replace(customer.phone,'[^0-9]','','g'),customer.email,customer.telegram) ILIKE :search ESCAPE '\\'`,
        { search: `%${needle}%` },
      );
    }
    query
      .addSelect(display, 'customer_name')
      .orderBy(
        input.sort === 'name' ? 'customer_name' : 'customer.created_at',
        input.direction === 'asc' ? 'ASC' : 'DESC',
      )
      .addOrderBy(
        'customer.customer_id',
        input.direction === 'asc' ? 'ASC' : 'DESC',
      );
    const total = await query.clone().getCount();
    const rows = await query
      .skip((input.page - 1) * input.limit)
      .take(input.limit)
      .getRawAndEntities<{ customer_name: string }>();
    return {
      items: rows.entities.map((row, index) =>
        Object.assign(row, {
          displayName: rows.raw[index]!.customer_name,
        }),
      ),
      total,
      page: input.page,
      limit: input.limit,
    };
  }
  currentIdentity(
    customerId: number,
    personId: number,
    manager = this.source.manager,
  ): Promise<CustomerIdentityDocumentEntity | null> {
    return manager.findOneBy(CustomerIdentityDocumentEntity, {
      customerId,
      customerPersonId: personId,
      isCurrent: true,
    });
  }
  async detail(customerId: number, manager = this.source.manager) {
    const customer = await this.requireCustomer(customerId, manager);
    return (await this.detailMany([customer], manager)).get(customerId)!;
  }
  async detailMany(customers: CustomerEntity[], manager = this.source.manager) {
    const ids = customers.map((row) => row.customerId);
    const scope = { customerId: In(ids) };
    const [
      persons,
      identityDocuments,
      reviews,
      bankAccounts,
      questionnaires,
      wallets,
      documents,
      consents,
      walletVerifications,
    ] = await Promise.all([
      manager.find(CustomerPersonEntity, {
        where: scope,
        order: { customerPersonId: 'ASC' },
      }),
      manager.find(CustomerIdentityDocumentEntity, {
        where: { ...scope, isCurrent: true },
      }),
      manager.find(CustomerReviewEntity, {
        where: scope,
        order: { customerReviewId: 'DESC' },
      }),
      manager.find(CustomerBankAccountEntity, {
        where: scope,
        order: { customerBankAccountId: 'ASC' },
      }),
      manager.find(CustomerQuestionnaireEntity, { where: scope }),
      manager.find(CustomerWalletEntity, {
        where: scope,
        order: { customerWalletId: 'DESC' },
      }),
      manager.find(DocumentFileEntity, {
        where: scope,
        order: { createdAt: 'DESC' },
      }),
      manager.find(CustomerConsentEntity, {
        where: scope,
        order: { createdAt: 'DESC' },
      }),
      manager.find(CustomerWalletVerificationEntity, {
        where: scope,
        order: { createdAt: 'DESC' },
      }),
    ]);
    return new Map(
      customers.map((customer) => [
        customer.customerId,
        {
          customer,
          persons: persons.filter(
            (row) => row.customerId === customer.customerId,
          ),
          identityDocuments: identityDocuments.filter(
            (row) => row.customerId === customer.customerId,
          ),
          reviews: reviews.filter(
            (row) => row.customerId === customer.customerId,
          ),
          bankAccounts: bankAccounts.filter(
            (row) => row.customerId === customer.customerId,
          ),
          questionnaire:
            questionnaires.find(
              (row) => row.customerId === customer.customerId,
            ) ?? null,
          wallets: wallets.filter(
            (row) => row.customerId === customer.customerId,
          ),
          documents: documents.filter(
            (row) => row.customerId === customer.customerId,
          ),
          consents: consents.filter(
            (row) => row.customerId === customer.customerId,
          ),
          walletVerifications: walletVerifications.filter(
            (row) => row.customerId === customer.customerId,
          ),
        },
      ]),
    );
  }
  async requireHistorySnapshot(
    customerId: number,
    eventId: string,
    manager: EntityManager,
  ): Promise<{ snapshotId: string; encryptedChanges: string }> {
    const rows = await manager.query<
      Array<{ snapshotId: string; encryptedChanges: string }>
    >(
      `
      SELECT snapshot.customer_audit_snapshot_id AS "snapshotId", snapshot.encrypted_changes AS "encryptedChanges"
      FROM audit.event event JOIN crm.customer_audit_snapshot snapshot
      ON snapshot.customer_audit_snapshot_id::text=event.details->>'snapshotId' AND snapshot.customer_id=$1
      WHERE event.event_id=$2::uuid AND event.resource_type='customer' AND event.resource_id=$1::text
      AND event.deleted_at IS NULL AND snapshot.deleted_at IS NULL`,
      [customerId, eventId],
    );
    if (!rows[0]) throw new CustomerError('customer_history_not_found');
    return rows[0];
  }
  async noteAuthorName(
    userId: number,
    manager: EntityManager,
  ): Promise<string | null> {
    const user = await manager.findOneBy(UserEntity, { userId });
    return user
      ? [user.lastName, user.firstName, user.middleName].join(' ')
      : null;
  }
  async notes(
    customerId: number,
    cursor: { at: string; id: string } | null,
    limit: number,
  ): Promise<
    Array<
      Pick<
        CustomerNoteEntity,
        | 'customerNoteId'
        | 'customerId'
        | 'text'
        | 'createdBy'
        | 'createdAt'
        | 'updatedAt'
      > & { authorDisplayName: string | null }
    >
  > {
    return this.source.manager.query(
      `
      SELECT note.customer_note_id AS "customerNoteId", note.customer_id AS "customerId", note.text,
      note.created_by AS "createdBy", note.created_at AS "createdAt", note.updated_at AS "updatedAt",
      NULLIF(concat_ws(' ',author.last_name,author.first_name,author.middle_name),'') AS "authorDisplayName"
      FROM crm.customer_note note
      LEFT JOIN auth."user" author ON author.user_id=note.created_by AND author.deleted_at IS NULL
      WHERE note.customer_id=$1 AND note.deleted_at IS NULL
      ${cursor ? "AND (date_trunc('milliseconds',note.created_at),note.customer_note_id)<($3::timestamptz,$4::integer)" : ''}
      ORDER BY date_trunc('milliseconds',note.created_at) DESC,note.customer_note_id DESC LIMIT $2`,
      cursor ? [customerId, limit, cursor.at, cursor.id] : [customerId, limit],
    );
  }
  async activity(
    customerId: number,
    cursor: { at: string; id: string } | null,
    limit: number,
    manager: EntityManager = this.source.manager,
  ) {
    await this.requireCustomer(customerId, manager);
    return manager.query<
      Array<{
        id: string;
        occurredAt: Date;
        action: string;
        actorUserId: number | null;
        effectiveUserId: number | null;
        actorDisplayName: string | null;
        impersonationSessionUuid: string | null;
        details: Record<string, unknown>;
      }>
    >(
      `
      SELECT event.event_id::text AS id,date_trunc('milliseconds',event.occurred_at) AS "occurredAt",event.action,event.actor_user_id AS "actorUserId",event.effective_user_id AS "effectiveUserId",
      NULLIF(concat_ws(' ',actor.last_name,actor.first_name,actor.middle_name),'') AS "actorDisplayName",event.impersonation_session_uuid AS "impersonationSessionUuid",event.details
      FROM audit.event event LEFT JOIN auth."user" actor ON actor.user_id=event.actor_user_id AND actor.deleted_at IS NULL
      WHERE event.resource_type='customer' AND event.resource_id=$1 AND event.deleted_at IS NULL
      ${cursor ? "AND (date_trunc('milliseconds',event.occurred_at),event.event_id)<($3::timestamptz,$4::uuid)" : ''}
      ORDER BY date_trunc('milliseconds',event.occurred_at) DESC,event.event_id DESC LIMIT $2`,
      cursor
        ? [String(customerId), limit, cursor.at, cursor.id]
        : [String(customerId), limit],
    );
  }
}
