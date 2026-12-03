import { Injectable } from '@nestjs/common';
import { DataSource, IsNull, type EntityManager } from 'typeorm';
import type { QueryDeepPartialEntity } from 'typeorm/query-builder/QueryPartialEntity.js';
import { CustomerKycCheckEntity } from '../entity/customer-kyc-check.entity.js';
import { KycError } from '../kyc.errors.js';
import { persistWithConstraints } from '../../database/postgres-error.js';
import { CustomerKycExchangeEntity } from '../entity/customer-kyc-exchange.entity.js';
import type { KycCursor } from '../kyc-rules.js';

@Injectable()
export class KycRepository {
  constructor(private readonly source: DataSource) {}
  create(
    manager: EntityManager,
    row: CustomerKycCheckEntity,
  ): Promise<CustomerKycCheckEntity> {
    return persistWithConstraints(() => manager.save(row), {
      uq_customer_kyc_active: () => new KycError('kyc_check_active'),
    });
  }
  async require(
    customerId: number,
    id: string,
    manager = this.source.manager,
    lock = false,
  ): Promise<CustomerKycCheckEntity> {
    const row = await manager.findOne(CustomerKycCheckEntity, {
      where: { customerId, customerKycCheckId: id },
      ...(lock ? { lock: { mode: 'pessimistic_write' as const } } : {}),
    });
    if (!row) throw new KycError('kyc_check_not_found');
    return row;
  }
  list(
    customerId: number,
    personId: number,
    cursor?: KycCursor,
  ): Promise<CustomerKycCheckEntity[]> {
    const query = this.source.manager
      .getRepository(CustomerKycCheckEntity)
      .createQueryBuilder('kyc')
      .where(
        'kyc.customer_id=:customerId AND kyc.customer_person_id=:personId',
        { customerId, personId },
      );
    if (cursor)
      query.andWhere(
        "(date_trunc('milliseconds',kyc.created_at),kyc.customer_kyc_check_id)<(:at::timestamptz,:cursorId::uuid)",
        { at: cursor.at, cursorId: cursor.id },
      );
    return query
      .orderBy("date_trunc('milliseconds',kyc.created_at)", 'DESC')
      .addOrderBy('kyc.customer_kyc_check_id', 'DESC')
      .take(21)
      .getMany();
  }
  async fileName(fileId: string): Promise<string | null> {
    const [row] = await this.source.manager.query<Array<{ name: string }>>(
      'SELECT original_name AS name FROM crm.document_file WHERE document_file_id=$1 AND deleted_at IS NULL',
      [fileId],
    );
    return row?.name ?? null;
  }
  recordExchange(
    manager: EntityManager,
    row: CustomerKycExchangeEntity,
  ): Promise<CustomerKycExchangeEntity> {
    return manager.save(row);
  }
  exchanges(
    checkId: string,
    cursor?: KycCursor,
  ): Promise<CustomerKycExchangeEntity[]> {
    const query = this.source.manager
      .getRepository(CustomerKycExchangeEntity)
      .createQueryBuilder('exchange')
      .select([
        'exchange.customerKycExchangeId',
        'exchange.customerKycCheckId',
        'exchange.operation',
        'exchange.responseStatus',
        'exchange.errorCode',
        'exchange.truncated',
        'exchange.receivedAt',
        'exchange.createdAt',
      ])
      .where('exchange.customer_kyc_check_id=:checkId', { checkId });
    if (cursor)
      query.andWhere(
        "(date_trunc('milliseconds',exchange.created_at),exchange.customer_kyc_exchange_id)<(:at::timestamptz,:cursorId::uuid)",
        { at: cursor.at, cursorId: cursor.id },
      );
    return query
      .orderBy("date_trunc('milliseconds',exchange.created_at)", 'DESC')
      .addOrderBy('exchange.customer_kyc_exchange_id', 'DESC')
      .take(21)
      .getMany();
  }
  async requireExchange(
    checkId: string,
    exchangeId: string,
    manager: EntityManager,
  ): Promise<CustomerKycExchangeEntity> {
    const row = await manager.findOneBy(CustomerKycExchangeEntity, {
      customerKycCheckId: checkId,
      customerKycExchangeId: exchangeId,
    });
    if (!row) throw new KycError('kyc_check_not_found');
    return row;
  }
  async isCurrent(
    row: CustomerKycCheckEntity,
    manager = this.source.manager,
  ): Promise<boolean> {
    const [value] = await manager.query<Array<{ current: boolean }>>(
      `SELECT EXISTS(
      SELECT 1 FROM crm.customer c
      JOIN crm.customer_person p ON p.customer_id=c.customer_id AND p.customer_person_id=$2 AND p.deleted_at IS NULL
      JOIN crm.customer_identity_document d ON d.customer_id=c.customer_id AND d.customer_person_id=p.customer_person_id AND d.customer_identity_document_id=$3 AND d.is_current AND d.deleted_at IS NULL
      JOIN crm.document_file f ON f.customer_id=c.customer_id AND f.customer_person_id=p.customer_person_id AND f.document_file_id=$6 AND f.kind='identity' AND f.state='available' AND f.deleted_at IS NULL
      WHERE c.customer_id=$1 AND c.deleted_at IS NULL AND c.version=$4 AND p.version=$5
    ) AS current`,
      [
        row.customerId,
        row.customerPersonId,
        row.customerIdentityDocumentId,
        row.customerVersion,
        row.personVersion,
        row.documentFileId,
      ],
    );
    return value?.current === true;
  }
  async claimNext(manager: EntityManager): Promise<{
    row: CustomerKycCheckEntity;
    operation: 'submit' | 'poll' | 'recover';
  } | null> {
    const [guard] = await manager.query<Array<{ locked: boolean }>>(
      'SELECT pg_try_advisory_xact_lock(17960832,1) AS locked',
    );
    if (!guard?.locked) return null;
    const [pace] = await manager.query<Array<{ wait: boolean }>>(
      `SELECT EXISTS(SELECT 1 FROM crm.customer_kyc_check WHERE deleted_at IS NULL AND last_attempt_at>clock_timestamp()-interval '1 second') AS wait`,
    );
    if (pace?.wait) return null;
    const [candidate] = await manager.query<
      Array<{ id: string }>
    >(`SELECT customer_kyc_check_id AS id FROM crm.customer_kyc_check
      WHERE deleted_at IS NULL AND state IN ('queued','submitting','processing') AND next_attempt_at<=clock_timestamp()
        AND (lease_until IS NULL OR lease_until<clock_timestamp())
      ORDER BY next_attempt_at,created_at,customer_kyc_check_id FOR UPDATE SKIP LOCKED LIMIT 1`);
    if (!candidate) return null;
    const row = await manager.findOneByOrFail(CustomerKycCheckEntity, {
      customerKycCheckId: candidate.id,
    });
    const operation =
      row.state === 'queued'
        ? 'submit'
        : row.state === 'submitting'
          ? 'recover'
          : 'poll';
    await manager
      .createQueryBuilder()
      .update(CustomerKycCheckEntity)
      .set({
        state: operation === 'submit' ? 'submitting' : row.state,
        lastAttemptAt: () => 'clock_timestamp()',
        leaseUntil: () => "clock_timestamp()+interval '120 seconds'",
      })
      .where('customer_kyc_check_id=:id AND deleted_at IS NULL', {
        id: candidate.id,
      })
      .execute();
    return {
      row: await this.require(row.customerId, candidate.id, manager),
      operation,
    };
  }
  async update(
    manager: EntityManager,
    row: CustomerKycCheckEntity,
    changes: QueryDeepPartialEntity<CustomerKycCheckEntity>,
  ): Promise<CustomerKycCheckEntity> {
    await manager.update(
      CustomerKycCheckEntity,
      { customerKycCheckId: row.customerKycCheckId, deletedAt: IsNull() },
      changes,
    );
    return this.require(row.customerId, row.customerKycCheckId, manager);
  }
}
