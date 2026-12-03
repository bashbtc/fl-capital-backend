import { DocumentError } from '../documents.errors.js';
import { Injectable } from '@nestjs/common';
import { DataSource, IsNull, type EntityManager } from 'typeorm';
import { DocumentFileEntity } from '../entity/document-file.entity.js';
import { CustomerConsentEntity } from '../../customers/entity/customer-consent.entity.js';

@Injectable()
export class DocumentRepository {
  constructor(private readonly source: DataSource) {}
  async requireFile(
    customerId: number,
    id: string,
    manager = this.source.manager,
  ): Promise<DocumentFileEntity> {
    const row = await manager.findOneBy(DocumentFileEntity, {
      customerId,
      documentFileId: id,
    });
    if (!row) throw new DocumentError('document_not_found');
    return row;
  }
  async requireConsent(
    customerId: number,
    id: string,
    manager = this.source.manager,
  ): Promise<CustomerConsentEntity> {
    const row = await manager.findOneBy(CustomerConsentEntity, {
      customerId,
      customerConsentId: id,
    });
    if (!row) throw new DocumentError('consent_not_found');
    return row;
  }
  async reserveConsentId(manager: EntityManager): Promise<string> {
    const rows = await manager.query<Array<{ id: string }>>(
      'SELECT uuidv7()::text AS id',
    );
    return rows[0]!.id;
  }
  async recordPendingAttempt(id: string): Promise<void> {
    // Operational retry scheduling; no decision or availability changes here.
    await this.source.manager.update(
      DocumentFileEntity,
      { documentFileId: id, state: 'pending_storage', deletedAt: IsNull() },
      { updatedAt: new Date() },
    );
  }
  pendingFiles(): Promise<DocumentFileEntity[]> {
    return this.source.manager.find(DocumentFileEntity, {
      where: { state: 'pending_storage' },
      order: { updatedAt: 'ASC', documentFileId: 'ASC' },
      take: 25,
    });
  }
}
