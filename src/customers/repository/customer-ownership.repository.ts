import { Injectable } from '@nestjs/common';
import { DataSource, In, IsNull, LessThan, type EntityManager } from 'typeorm';
import { CustomerOwnershipRevisionEntity } from '../entity/customer-ownership-revision.entity.js';
import { CustomerOwnershipEvidenceEntity } from '../entity/customer-ownership-evidence.entity.js';
import { DocumentFileEntity } from '../../documents/entity/document-file.entity.js';
import { UserEntity } from '../../users/entity/user.entity.js';
import { OwnershipError } from '../customers-ownership.errors.js';

const metadata = {
  revision: true,
  createdAt: true,
  createdBy: true,
} as const;

const fileMetadata = {
  documentFileId: true,
  originalName: true,
  state: true,
} as const;

export type OwnershipRevisionMetadata = Pick<
  CustomerOwnershipRevisionEntity,
  keyof typeof metadata
>;
export type OwnershipFileMetadata = Pick<
  DocumentFileEntity,
  keyof typeof fileMetadata
>;

@Injectable()
export class CustomerOwnershipRepository {
  constructor(private readonly source: DataSource) {}

  currentMetadata(
    customerId: number,
  ): Promise<OwnershipRevisionMetadata | null> {
    return this.source.manager.findOne(CustomerOwnershipRevisionEntity, {
      select: metadata,
      where: { customerId },
      order: { revision: 'DESC' },
    });
  }

  history(
    customerId: number,
    limit: number,
    before?: number,
  ): Promise<OwnershipRevisionMetadata[]> {
    return this.source.manager.find(CustomerOwnershipRevisionEntity, {
      select: metadata,
      where: { customerId, ...(before ? { revision: LessThan(before) } : {}) },
      order: { revision: 'DESC' },
      take: limit,
    });
  }

  async authors(
    ids: number[],
    manager = this.source.manager,
  ): Promise<Map<number, string>> {
    if (!ids.length) return new Map();
    const users = await manager.find(UserEntity, {
      select: {
        userId: true,
        lastName: true,
        firstName: true,
        middleName: true,
      },
      where: { userId: In([...new Set(ids)]) },
    });
    return new Map(
      users.map((user) => [
        user.userId,
        [user.lastName, user.firstName, user.middleName]
          .filter(Boolean)
          .join(' '),
      ]),
    );
  }

  currentSnapshot(
    customerId: number,
    manager: EntityManager,
  ): Promise<CustomerOwnershipRevisionEntity | null> {
    return manager.findOne(CustomerOwnershipRevisionEntity, {
      where: { customerId },
      order: { revision: 'DESC' },
    });
  }

  async requireSnapshot(
    customerId: number,
    revision: number,
    manager: EntityManager,
  ): Promise<CustomerOwnershipRevisionEntity> {
    const row = await manager.findOneBy(CustomerOwnershipRevisionEntity, {
      customerId,
      revision,
    });
    if (!row) throw new OwnershipError('ownership_revision_not_found');
    return row;
  }

  async nextReservedRevisionNumber(
    customerId: number,
    manager: EntityManager,
  ): Promise<number> {
    // Retired revision numbers stay reserved in the customer's immutable history.
    const row = await manager.findOne(CustomerOwnershipRevisionEntity, {
      select: { revision: true },
      where: { customerId },
      order: { revision: 'DESC' },
      withDeleted: true,
    });
    return (row?.revision ?? 0) + 1;
  }

  saveSnapshot(
    row: CustomerOwnershipRevisionEntity,
    manager: EntityManager,
  ): Promise<CustomerOwnershipRevisionEntity> {
    return manager.save(CustomerOwnershipRevisionEntity, row);
  }

  async linkAvailableEvidence(
    customerId: number,
    revision: number,
    ids: string[],
    manager: EntityManager,
  ): Promise<void> {
    if (!ids.length) return;
    const count = await manager.countBy(DocumentFileEntity, {
      customerId,
      documentFileId: In(ids),
      customerPersonId: IsNull(),
      kind: 'ownership',
      state: 'available',
    });
    if (count !== ids.length)
      throw new OwnershipError('ownership_evidence_invalid', [
        { field: 'evidence', code: 'invalid' },
      ]);
    await manager.insert(
      CustomerOwnershipEvidenceEntity,
      ids.map((documentFileId) => ({ customerId, revision, documentFileId })),
    );
  }

  async linkedEvidence(
    customerId: number,
    revision: number,
    manager: EntityManager,
  ): Promise<OwnershipFileMetadata[]> {
    const links = await manager.findBy(CustomerOwnershipEvidenceEntity, {
      customerId,
      revision,
    });
    if (!links.length) return [];
    return manager.find(DocumentFileEntity, {
      select: fileMetadata,
      where: {
        customerId,
        documentFileId: In(links.map((row) => row.documentFileId)),
        kind: 'ownership',
        customerPersonId: IsNull(),
      },
      order: { documentFileId: 'ASC' },
    });
  }

  evidenceLibrary(
    customerId: number,
    limit: number,
    manager: EntityManager,
    before?: string,
  ): Promise<OwnershipFileMetadata[]> {
    return manager.find(DocumentFileEntity, {
      select: fileMetadata,
      where: {
        customerId,
        kind: 'ownership',
        customerPersonId: IsNull(),
        ...(before ? { documentFileId: LessThan(before) } : {}),
      },
      order: { documentFileId: 'DESC' },
      take: limit,
    });
  }
}
