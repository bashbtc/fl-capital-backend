import { Injectable } from '@nestjs/common';
import { DataSource, type EntityManager, IsNull } from 'typeorm';
import { CustomerEntity } from '../../customers/entity/customer.entity.js';
import { UserEntity } from '../../users/entity/user.entity.js';
import { DocumentFileEntity } from '../../documents/entity/document-file.entity.js';
import { CustomerInvestorTestEntity } from '../entity/customer-investor-test.entity.js';
import { CustomerInvestorDocumentEntity } from '../entity/customer-investor-document.entity.js';
import { CustomerInvestorAttachmentEntity } from '../entity/customer-investor-attachment.entity.js';
import { InvestorError } from '../investors.errors.js';
import type { InvestorDocumentKind } from '../investors.types.js';
import type { InvestorAuthorDto } from '../dto/investor.dto.js';
@Injectable()
export class InvestorRepository {
  constructor(private readonly source: DataSource) {}
  creationRequest(
    customerId: number,
    requestId: string,
    manager: EntityManager,
  ) {
    return manager.findOneBy(CustomerInvestorTestEntity, {
      customerId,
      creationRequestId: requestId,
    });
  }
  async requireTest(
    customerId: number,
    id: string,
    manager = this.source.manager,
    lock = false,
  ): Promise<CustomerInvestorTestEntity> {
    const row = await manager.findOne(CustomerInvestorTestEntity, {
      where: { customerId, customerInvestorTestId: id },
      ...(lock ? { lock: { mode: 'pessimistic_write' as const } } : {}),
    });
    if (!row) throw new InvestorError('investor_test_not_found');
    return row;
  }
  async historicalAuthor(
    id: number,
    manager = this.source.manager,
  ): Promise<InvestorAuthorDto> {
    const row = await manager.findOne(UserEntity, {
      where: { userId: id },
      withDeleted: true,
      select: {
        userId: true,
        firstName: true,
        middleName: true,
        lastName: true,
      },
    });
    if (!row) throw new Error('Investor actor reference is missing');
    return {
      userId: id,
      fullName: [row.lastName, row.firstName, row.middleName].join(' '),
    };
  }
  reserveId(manager: EntityManager): Promise<string> {
    return manager
      .query<Array<{ id: string }>>('SELECT uuidv7()::text AS id')
      .then((rows) => rows[0]!.id);
  }
  async reserveAttemptNumber(
    customer: CustomerEntity,
    manager: EntityManager,
  ): Promise<number> {
    const number = customer.investorNextAttemptNumber;
    await manager.update(
      CustomerEntity,
      { customerId: customer.customerId, deletedAt: IsNull() },
      { investorNextAttemptNumber: number + 1 },
    );
    return number;
  }
  async assignStatus(
    customer: CustomerEntity,
    attemptId: string,
    isQualified: boolean,
    qualifiedOn: string | null,
    actor: number,
    at: Date,
    manager: EntityManager,
  ): Promise<void> {
    await manager.update(
      CustomerEntity,
      {
        customerId: customer.customerId,
        investorVersion: customer.investorVersion,
        deletedAt: IsNull(),
      },
      {
        investorIsQualified: isQualified,
        investorQualifiedOn: qualifiedOn,
        investorAssignedBy: actor,
        investorAssignedAt: at,
        investorSourceAttemptId: attemptId,
        investorVersion: customer.investorVersion + 1,
      },
    );
  }
  async listTests(
    customerId: number,
    limit: number,
    cursor?: { at: string; id: string },
  ): Promise<CustomerInvestorTestEntity[]> {
    const q = this.source.manager
      .getRepository(CustomerInvestorTestEntity)
      .createQueryBuilder('test')
      .where('test.customer_id=:customerId', { customerId });
    if (cursor)
      q.andWhere(
        "(date_trunc('milliseconds',test.created_at),test.customer_investor_test_id)<(:at::timestamptz,:cursorId::uuid)",
        { at: cursor.at, cursorId: cursor.id },
      );
    return q
      .orderBy("date_trunc('milliseconds',test.created_at)", 'DESC')
      .addOrderBy('test.customer_investor_test_id', 'DESC')
      .take(limit + 1)
      .getMany();
  }
  documentForKind(
    attemptId: string,
    kind: InvestorDocumentKind,
    manager: EntityManager,
  ) {
    return manager.findOneBy(CustomerInvestorDocumentEntity, {
      customerInvestorTestId: attemptId,
      kind,
    });
  }
  async requireDocument(
    customerId: number,
    id: string,
    manager = this.source.manager,
  ): Promise<CustomerInvestorDocumentEntity> {
    const row = await manager.findOneBy(CustomerInvestorDocumentEntity, {
      customerId,
      customerInvestorDocumentId: id,
    });
    if (!row) throw new InvestorError('investor_document_not_found');
    return row;
  }
  documents(attemptId: string, manager = this.source.manager) {
    return manager.find(CustomerInvestorDocumentEntity, {
      where: { customerInvestorTestId: attemptId },
      order: { createdAt: 'ASC', customerInvestorDocumentId: 'ASC' },
    });
  }
  attachments(attemptId: string, manager = this.source.manager) {
    return manager.find(CustomerInvestorAttachmentEntity, {
      where: { customerInvestorTestId: attemptId },
      order: { createdAt: 'ASC', customerInvestorAttachmentId: 'ASC' },
    });
  }
  async requireAttachment(
    customerId: number,
    attemptId: string,
    id: string,
    manager: EntityManager,
  ) {
    const row = await manager.findOneBy(CustomerInvestorAttachmentEntity, {
      customerId,
      customerInvestorTestId: attemptId,
      customerInvestorAttachmentId: id,
    });
    if (!row) throw new InvestorError('investor_attachment_not_found');
    return row;
  }
  async availableScans(
    attemptId: string,
    customerId: number,
    personId: number,
    manager: EntityManager,
  ): Promise<number> {
    return manager
      .getRepository(CustomerInvestorAttachmentEntity)
      .createQueryBuilder('link')
      .innerJoin(
        DocumentFileEntity,
        'file',
        'file.document_file_id=link.document_file_id AND file.customer_id=link.customer_id AND file.customer_person_id=link.customer_person_id AND file.deleted_at IS NULL',
      )
      .where(
        'link.customer_investor_test_id=:attemptId AND link.customer_id=:customerId AND link.customer_person_id=:personId AND file.state=:state AND file.kind=:kind AND file.mime_type IN (:...mimes)',
        {
          attemptId,
          customerId,
          personId,
          state: 'available',
          kind: 'other',
          mimes: ['application/pdf', 'image/jpeg', 'image/png'],
        },
      )
      .getCount();
  }
  async fileMetadata(fileId: string, manager = this.source.manager) {
    return manager.findOne(DocumentFileEntity, {
      where: { documentFileId: fileId },
      select: { documentFileId: true, originalName: true },
    });
  }
  softUnlink(id: string, manager: EntityManager) {
    return manager.softDelete(CustomerInvestorAttachmentEntity, {
      customerInvestorAttachmentId: id,
    });
  }
}
