import { Injectable } from '@nestjs/common';
import { DataSource, In, IsNull, LessThan, type EntityManager } from 'typeorm';
import { CustomerEntity } from '../../customers/entity/customer.entity.js';
import { UserEntity } from '../../users/entity/user.entity.js';
import { persistWithConstraints } from '../../database/postgres-error.js';
import { CompanyCheckError } from '../company-checks.errors.js';
import { CustomerCompanyCheckEntity as Check } from '../entity/customer-company-check.entity.js';
import { CustomerCompanyCheckRequestEntity as Call } from '../entity/customer-company-check-request.entity.js';
import { CompanyCheckProviderStateEntity as Provider } from '../entity/company-check-provider-state.entity.js';

@Injectable()
export class CompanyCheckRepository {
  constructor(private readonly source: DataSource) {}

  async nextCheckId(manager: EntityManager): Promise<number> {
    const [row] = await manager.query<{ id: number }[]>(
      "SELECT nextval(pg_get_serial_sequence('crm.customer_company_check','customer_company_check_id'))::int id",
    );
    return row!.id;
  }

  byRequest(
    customerId: number,
    requestId: string,
    manager: EntityManager,
  ): Promise<Check | null> {
    // A retired attempt still reserves its original idempotency key.
    return manager.findOne(Check, {
      where: { customerId, requestId },
      withDeleted: true,
    });
  }

  active(customerId: number, manager: EntityManager): Promise<Check | null> {
    return manager.findOneBy(Check, {
      customerId,
      state: In(['queued', 'running']),
    });
  }

  async create(row: Check, manager: EntityManager): Promise<void> {
    await persistWithConstraints(
      () =>
        manager
          .createQueryBuilder()
          .insert()
          // TypeORM omits generated integer columns unless explicitly listed.
          // The reserved ID must match the encrypted snapshot's AAD.
          .into(Check, [
            'customerCompanyCheckId',
            'customerId',
            'customerVersion',
            'createdBy',
            'requestId',
            'requestHash',
            'policyVersion',
            'requestedMethods',
            'reportSchemaVersion',
            'state',
            'encryptedSnapshot',
            'snapshotHash',
            'createdAt',
          ])
          .values(row)
          .execute(),
      {
        uq_active_company_check: () =>
          new CompanyCheckError('company_check_active'),
        uq_company_check_request_id: () =>
          new CompanyCheckError('company_check_request_conflict'),
      },
    );
  }

  checkHistory(
    customerId: number,
    cursor: number | undefined,
    take: number,
  ): Promise<Check[]> {
    return this.source.manager.find(Check, {
      where: {
        customerId,
        ...(cursor ? { customerCompanyCheckId: LessThan(cursor) } : {}),
      },
      order: { customerCompanyCheckId: 'DESC' },
      take,
    });
  }

  async requireCheck(
    customerId: number,
    id: number,
    manager = this.source.manager,
  ): Promise<Check> {
    const row = await manager.findOneBy(Check, {
      customerId,
      customerCompanyCheckId: id,
    });
    if (!row) throw new CompanyCheckError('company_check_not_found');
    return row;
  }

  async requestForDisclosure(
    customerId: number,
    checkId: number,
    requestId: number,
    manager: EntityManager,
  ): Promise<Call> {
    const row = await manager
      .createQueryBuilder(Call, 'call')
      .addSelect('call.encryptedResponse')
      .where(
        'call.customerId = :customerId AND call.customerCompanyCheckId = :checkId AND call.customerCompanyCheckRequestId = :requestId',
        { customerId, checkId, requestId },
      )
      .getOne();
    if (!row) throw new CompanyCheckError('company_check_response_not_found');
    return row;
  }

  requestHistory(
    checkId: number,
    cursor: number | undefined,
    take: number,
  ): Promise<Call[]> {
    return this.source.manager.find(Call, {
      where: {
        customerCompanyCheckId: checkId,
        ...(cursor ? { customerCompanyCheckRequestId: LessThan(cursor) } : {}),
      },
      order: { customerCompanyCheckRequestId: 'DESC' },
      take,
    });
  }

  callsForChecks(
    ids: number[],
    manager = this.source.manager,
  ): Promise<Call[]> {
    if (!ids.length) return Promise.resolve([]);
    return manager.find(Call, {
      where: { customerCompanyCheckId: In(ids) },
      order: { customerCompanyCheckRequestId: 'ASC' },
    });
  }

  async authors(
    ids: number[],
    manager = this.source.manager,
  ): Promise<Map<number, string>> {
    if (!ids.length) return new Map();
    const rows = await manager.find(UserEntity, {
      select: {
        userId: true,
        lastName: true,
        firstName: true,
        middleName: true,
      },
      where: { userId: In([...new Set(ids)]) },
    });
    return new Map(
      rows.map((row) => [
        row.userId,
        [row.lastName, row.firstName, row.middleName].filter(Boolean).join(' '),
      ]),
    );
  }

  async nextAvailable(dailyBudget: number, now: Date): Promise<Date | null> {
    const provider = await this.source.manager.findOneByOrFail(Provider, {
      providerCode: 'focus',
    });
    const day = now.toISOString().slice(0, 10);
    const tomorrow = new Date(day + 'T00:00:00Z').getTime() + 86400000;
    const time = Math.max(
      provider.cooldownUntil?.getTime() ?? 0,
      provider.nextRequestAt?.getTime() ?? 0,
      provider.leaseUntil?.getTime() ?? 0,
      provider.requestDay === day &&
        provider.reservedRequestCount >= dailyBudget
        ? tomorrow
        : 0,
    );
    return time > now.getTime() ? new Date(time) : null;
  }

  async provider(manager: EntityManager): Promise<Provider> {
    return manager.findOneOrFail(Provider, {
      where: { providerCode: 'focus' },
      lock: { mode: 'pessimistic_write' },
    });
  }

  /** All workers hold the provider row lock. Parent/child locks are taken after choosing work. */
  queued(now: Date, manager: EntityManager): Promise<Call | null> {
    return manager
      .createQueryBuilder(Call, 'r')
      .innerJoin(
        Check,
        'c',
        'c.customer_company_check_id=r.customer_company_check_id AND c.deleted_at IS NULL',
      )
      .innerJoin(
        CustomerEntity,
        'customer',
        'customer.customer_id=r.customer_id AND customer.deleted_at IS NULL',
      )
      .where(
        "r.state='queued' AND c.state IN ('queued','running') AND r.next_attempt_at<=:now AND (c.deadline_at IS NULL OR c.deadline_at>:now)",
        { now },
      )
      .andWhere(
        `(r.method='req' OR EXISTS (SELECT 1 FROM crm.customer_company_check_request prior
          WHERE prior.customer_company_check_id=r.customer_company_check_id AND prior.method='req'
          AND prior.state='succeeded' AND prior.accepted_for_report AND prior.deleted_at IS NULL))`,
      )
      .orderBy('r.next_attempt_at', 'ASC')
      .addOrderBy('r.customer_company_check_request_id', 'ASC')
      .getOne();
  }

  expiredClaim(now: Date, manager: EntityManager): Promise<Call | null> {
    return manager
      .createQueryBuilder(Call, 'r')
      .where("r.state='running' AND r.lease_until<=:now", { now })
      .orderBy('r.lease_until', 'ASC')
      .addOrderBy('r.customer_company_check_request_id', 'ASC')
      .getOne();
  }

  expiredCheck(now: Date, manager: EntityManager): Promise<Check | null> {
    return manager
      .createQueryBuilder(Check, 'c')
      .where("c.state='running' AND c.deadline_at<=:now", { now })
      .orderBy('c.deadline_at', 'ASC')
      .addOrderBy('c.customer_company_check_id', 'ASC')
      .getOne();
  }

  /** An issued call may be recorded after soft deletion, but never applied to that customer. */
  async lockWorkContext(
    customerId: number,
    id: number,
    manager: EntityManager,
  ) {
    const customer = await manager.findOne(CustomerEntity, {
      where: { customerId },
      withDeleted: true,
      lock: { mode: 'pessimistic_write' },
    });
    const check = await manager.findOne(Check, {
      where: { customerId, customerCompanyCheckId: id },
      withDeleted: true,
      lock: { mode: 'pessimistic_write' },
    });
    return { customer, check };
  }

  lockCallForOutcome(
    customerId: number,
    checkId: number,
    requestId: number,
    manager: EntityManager,
  ): Promise<Call | null> {
    return manager.findOne(Call, {
      where: {
        customerId,
        customerCompanyCheckId: checkId,
        customerCompanyCheckRequestId: requestId,
      },
      withDeleted: true,
      lock: { mode: 'pessimistic_write' },
    });
  }

  async skipQueued(
    checkId: number,
    now: Date,
    manager: EntityManager,
  ): Promise<void> {
    await manager.update(
      Call,
      { customerCompanyCheckId: checkId, state: 'queued', deletedAt: IsNull() },
      { state: 'skipped', completedAt: now },
    );
  }
}
