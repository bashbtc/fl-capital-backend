import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { DataSource, type EntityManager } from 'typeorm';
import type { UserAuditContext } from '../../audit/audit.types.js';
import { AuditWriter } from '../../audit/service/audit-writer.service.js';
import { OwnershipError } from '../customers-ownership.errors.js';
import { normalizeOwnership } from '../customer-ownership.rules.js';
import type {
  OwnershipEvidencePageDto,
  OwnershipFileDto,
  OwnershipHistoryDto,
  OwnershipRevealDto,
  OwnershipRevisionDto,
  OwnershipSnapshotDto,
  OwnershipSummaryDto,
  SaveOwnershipDto,
} from '../dto/customer-ownership.dto.js';
import { CustomerOwnershipRevisionEntity } from '../entity/customer-ownership-revision.entity.js';
import { CustomerRepository } from '../repository/customer.repository.js';
import {
  CustomerOwnershipRepository,
  type OwnershipFileMetadata,
  type OwnershipRevisionMetadata,
} from '../repository/customer-ownership.repository.js';
import { CustomerPrivacyService } from './customer-privacy.service.js';

const pageSize = 25;

function metadata(
  row: OwnershipRevisionMetadata,
  authors: ReadonlyMap<number, string>,
) {
  return {
    revision: row.revision,
    savedAt: row.createdAt.toISOString(),
    savedBy: authors.get(row.createdBy) ?? null,
  };
}

function fileMetadata(row: OwnershipFileMetadata): OwnershipFileDto {
  return {
    fileId: row.documentFileId,
    name: row.originalName,
    state: row.state,
  };
}

function binding(
  row: Pick<
    CustomerOwnershipRevisionEntity,
    'customerId' | 'customerOwnershipRevisionId'
  >,
): string {
  return (
    'customer-ownership:' +
    row.customerId +
    ':' +
    row.customerOwnershipRevisionId
  );
}

@Injectable()
export class CustomerOwnershipService {
  constructor(
    private readonly source: DataSource,
    private readonly customers: CustomerRepository,
    private readonly repository: CustomerOwnershipRepository,
    private readonly privacy: CustomerPrivacyService,
    private readonly audit: AuditWriter,
  ) {}

  private async requireCompany(
    id: number,
    manager?: EntityManager,
    lock = false,
  ): Promise<void> {
    if (
      (await this.customers.requireCustomer(id, manager, lock)).customerType !==
      'company'
    )
      throw new OwnershipError('ownership_not_applicable');
  }

  private snapshot(row: CustomerOwnershipRevisionEntity): OwnershipSnapshotDto {
    if (row.formatVersion !== 1)
      throw new Error('Unsupported ownership snapshot version');
    return this.privacy.decrypt<OwnershipSnapshotDto>(
      row.encryptedSnapshot,
      binding(row),
    );
  }

  async summary(id: number): Promise<OwnershipSummaryDto> {
    if ((await this.customers.requireCustomer(id)).customerType !== 'company')
      return { applicable: false, current: null };
    const current = await this.repository.currentMetadata(id);
    return {
      applicable: true,
      current: current
        ? metadata(current, await this.repository.authors([current.createdBy]))
        : null,
    };
  }

  async history(id: number, before?: number): Promise<OwnershipHistoryDto> {
    await this.requireCompany(id);
    const rows = await this.repository.history(id, pageSize + 1, before);
    const page = rows.slice(0, pageSize);
    const authors = await this.repository.authors(
      page.map((row) => row.createdBy),
    );
    return {
      items: page.map((row) => metadata(row, authors)),
      nextBefore: rows.length > pageSize ? page.at(-1)!.revision : null,
    };
  }

  async reveal(
    id: number,
    revision: number,
    actor: UserAuditContext,
  ): Promise<OwnershipRevealDto> {
    if (revision < 1 || revision > 2_147_483_647)
      throw new OwnershipError('ownership_revision_not_found');
    return this.source.transaction(async (manager) => {
      await this.requireCompany(id, manager, true);
      const row = await this.repository.requireSnapshot(id, revision, manager);
      const snapshot = this.snapshot(row);
      const files = await this.repository.linkedEvidence(id, revision, manager);
      await this.audit.append(
        {
          action: 'customer.ownership_details_viewed',
          payloadVersion: 1,
          resourceId: String(id),
          details: { revision },
        },
        actor,
        manager,
      );
      return {
        ...metadata(
          row,
          await this.repository.authors([row.createdBy], manager),
        ),
        snapshot,
        files: files.map(fileMetadata),
      };
    });
  }

  async evidence(
    id: number,
    before: string | undefined,
    actor: UserAuditContext,
  ): Promise<OwnershipEvidencePageDto> {
    return this.source.transaction(async (manager) => {
      await this.requireCompany(id, manager, true);
      const rows = await this.repository.evidenceLibrary(
        id,
        pageSize + 1,
        manager,
        before,
      );
      const page = rows.slice(0, pageSize);
      await this.audit.append(
        {
          action: 'customer.ownership_evidence_viewed',
          payloadVersion: 1,
          resourceId: String(id),
          details: {},
        },
        actor,
        manager,
      );
      return {
        items: page.map(fileMetadata),
        nextBefore: rows.length > pageSize ? page.at(-1)!.documentFileId : null,
      };
    });
  }

  async save(
    id: number,
    input: SaveOwnershipDto,
    actor: UserAuditContext,
  ): Promise<OwnershipRevisionDto> {
    const snapshot = normalizeOwnership(input.snapshot);
    return this.source.transaction(async (manager) => {
      await this.requireCompany(id, manager, true);
      const current = await this.repository.currentSnapshot(id, manager);
      if ((current?.revision ?? null) !== input.expectedRevision)
        throw new OwnershipError('ownership_version_conflict');
      if (current && isDeepStrictEqual(this.snapshot(current), snapshot))
        return metadata(
          current,
          await this.repository.authors([current.createdBy], manager),
        );
      const row = manager.create(CustomerOwnershipRevisionEntity, {
        customerId: id,
        customerOwnershipRevisionId: randomUUID(),
        revision: await this.repository.nextReservedRevisionNumber(id, manager),
        formatVersion: 1,
        createdBy: actor.userId,
      });
      row.encryptedSnapshot = this.privacy.encrypt(snapshot, binding(row));
      const saved = await this.repository.saveSnapshot(row, manager);
      await this.repository.linkAvailableEvidence(
        id,
        saved.revision,
        snapshot.evidence.map((file) => file.fileId),
        manager,
      );
      await this.audit.append(
        {
          action: 'customer.ownership_revision_saved',
          payloadVersion: 1,
          resourceId: String(id),
          details: { revision: saved.revision },
        },
        actor,
        manager,
      );
      return metadata(
        saved,
        await this.repository.authors([saved.createdBy], manager),
      );
    });
  }
}
