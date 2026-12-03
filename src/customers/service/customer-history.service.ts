import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { DataSource, type EntityManager } from 'typeorm';
import { AuditWriter } from '../../audit/service/audit-writer.service.js';
import type { UserAuditContext } from '../../audit/audit.types.js';
import { CustomerRepository } from '../repository/customer.repository.js';
import { CustomerPrivacyService } from './customer-privacy.service.js';
import { CustomerAuditSnapshotEntity } from '../entity/customer-audit-snapshot.entity.js';
import {
  publicCustomerChanges,
  type CustomerAuditAction,
  type CustomerAuditDetails,
  type CustomerFieldChange,
} from '../audit/customer-audit.definitions.js';

@Injectable()
export class CustomerHistoryService {
  constructor(
    private readonly source: DataSource,
    private readonly repository: CustomerRepository,
    private readonly privacy: CustomerPrivacyService,
    private readonly audit: AuditWriter,
  ) {}

  async append(
    manager: EntityManager,
    customerId: number,
    action: CustomerAuditAction,
    details: CustomerAuditDetails,
    context: UserAuditContext,
    changes?: readonly CustomerFieldChange[],
  ): Promise<void> {
    if (!changes?.length) {
      await this.audit.append(
        { action, payloadVersion: 1, resourceId: String(customerId), details },
        context,
        manager,
      );
      return;
    }
    const snapshotId = randomUUID();
    await manager.save(
      CustomerAuditSnapshotEntity,
      manager.create(CustomerAuditSnapshotEntity, {
        customerAuditSnapshotId: snapshotId,
        customerId,
        createdBy: context.userId,
        encryptedChanges: this.privacy.encrypt(
          { version: 1, changes },
          `customer-history:${customerId}:${snapshotId}`,
        ),
      }),
    );
    // Only the opaque reference and non-personal changes enter the global stream.
    await this.audit.append(
      {
        action,
        payloadVersion: 2,
        resourceId: String(customerId),
        details: {
          ...details,
          snapshotId,
          changes: details.changedFields ? publicCustomerChanges(changes) : [],
        },
      },
      context,
      manager,
    );
  }

  async reveal(
    customerId: number,
    eventId: string,
    context: UserAuditContext,
  ): Promise<{ changes: CustomerFieldChange[] }> {
    return this.source.transaction(async (manager) => {
      await this.repository.requireCustomer(customerId, manager, true);
      const snapshot = await this.repository.requireHistorySnapshot(
        customerId,
        eventId,
        manager,
      );
      const result = this.privacy.decrypt<{
        version: 1;
        changes: CustomerFieldChange[];
      }>(
        snapshot.encryptedChanges,
        `customer-history:${customerId}:${snapshot.snapshotId}`,
      );
      await this.audit.append(
        {
          action: 'customer.audit_changes_viewed',
          payloadVersion: 1,
          resourceId: String(customerId),
          details: { eventId },
        },
        context,
        manager,
      );
      return { changes: result.changes };
    });
  }
}
