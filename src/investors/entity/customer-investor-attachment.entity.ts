import { UserEntity } from '../../users/entity/user.entity.js';
import { CustomerInvestorDocumentEntity } from './customer-investor-document.entity.js';
import { DocumentFileEntity } from '../../documents/entity/document-file.entity.js';
import { CustomerInvestorTestEntity } from './customer-investor-test.entity.js';
import {
  Index,
  ForeignKey,
  Column,
  PrimaryColumn,
  CreateDateColumn,
  UpdateDateColumn,
  DeleteDateColumn,
  Entity,
} from 'typeorm';
import { INVESTOR_ATTACHMENT_ROLES } from '../investors.types.js';
@Index('uq_investor_attachment_active', { synchronize: false })
@Index('idx_investor_attachment_timeline', { synchronize: false })
@ForeignKey(
  () => CustomerInvestorTestEntity,
  ['customerId', 'customerPersonId', 'customerInvestorTestId'] as const,
  ['customerId', 'customerPersonId', 'customerInvestorTestId'] as const,
  {
    name: 'customer_investor_attachment_customer_id_customer_person_i_fkey',
    onDelete: 'RESTRICT',
    onUpdate: 'NO ACTION',
  },
)
@ForeignKey(
  () => DocumentFileEntity,
  ['customerId', 'customerPersonId', 'documentFileId'] as const,
  ['customerId', 'customerPersonId', 'documentFileId'] as const,
  {
    name: 'customer_investor_attachment_customer_id_customer_person__fkey1',
    onDelete: 'RESTRICT',
    onUpdate: 'NO ACTION',
  },
)
@ForeignKey(
  () => CustomerInvestorDocumentEntity,
  [
    'customerId',
    'customerPersonId',
    'customerInvestorTestId',
    'customerInvestorDocumentId',
  ] as const,
  [
    'customerId',
    'customerPersonId',
    'customerInvestorTestId',
    'customerInvestorDocumentId',
  ] as const,
  {
    name: 'customer_investor_attachment_customer_id_customer_person__fkey2',
    onDelete: 'RESTRICT',
    onUpdate: 'NO ACTION',
  },
)
@ForeignKey(() => UserEntity, ['createdBy'] as const, ['userId'] as const, {
  name: 'customer_investor_attachment_created_by_fkey',
  onDelete: 'RESTRICT',
  onUpdate: 'NO ACTION',
})
@Entity({
  schema: 'crm',
  name: 'customer_investor_attachment',
  comment:
    'Persistent investor workflow records; manual decisions and immutable evidence.',
})
export class CustomerInvestorAttachmentEntity {
  @PrimaryColumn({
    name: 'customer_investor_attachment_id',
    type: 'uuid',
    default: () => 'uuidv7()',
    comment: 'Opaque id of this investor record.',
  })
  customerInvestorAttachmentId: string;
  @Column({
    name: 'customer_id',
    type: 'integer',
    nullable: false,
    comment: 'Owning customer.',
  })
  customerId: number;
  @Column({
    name: 'customer_person_id',
    type: 'integer',
    nullable: false,
    comment: 'Individual customer persona.',
  })
  customerPersonId: number;
  @Column({
    name: 'customer_investor_test_id',
    type: 'uuid',
    nullable: false,
    comment: 'Attempt owning this evidence link.',
  })
  customerInvestorTestId: string;
  @Column({
    name: 'document_file_id',
    type: 'uuid',
    nullable: false,
    comment: 'Private original file; bytes remain in document storage.',
  })
  documentFileId: string;
  @Column({
    name: 'role',
    type: 'enum',
    nullable: false,
    comment: 'Role of the scan, including one combined package.',
    enum: INVESTOR_ATTACHMENT_ROLES,
    enumName: 'customer_investor_attachment_role',
  })
  role: (typeof INVESTOR_ATTACHMENT_ROLES)[number];
  @Column({
    name: 'customer_investor_document_id',
    type: 'uuid',
    nullable: true,
    comment: 'Optional exact printed artifact signed by the customer.',
  })
  customerInvestorDocumentId: string | null;
  @Column({
    name: 'created_by',
    type: 'integer',
    nullable: false,
    comment: 'Authenticated administrator who created this record.',
  })
  createdBy: number;
  @CreateDateColumn({
    name: 'created_at',
    type: 'timestamptz',
    nullable: false,
    comment: 'Server creation time.',
  })
  createdAt: Date;
  @UpdateDateColumn({
    name: 'updated_at',
    type: 'timestamptz',
    nullable: false,
    comment: 'Last lifecycle update time.',
  })
  updatedAt: Date;
  @DeleteDateColumn({
    name: 'deleted_at',
    type: 'timestamptz',
    nullable: true,
    comment: 'Soft deletion; excluded from normal reads.',
  })
  deletedAt: Date | null;
}
