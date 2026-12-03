import {
  Check,
  ForeignKey,
  Index,
  Unique,
  Column,
  PrimaryGeneratedColumn,
  CreateDateColumn,
  UpdateDateColumn,
  DeleteDateColumn,
  Entity,
} from 'typeorm';
import { CustomerEntity } from './customer.entity.js';
import { UserEntity } from '../../users/entity/user.entity.js';
import { CustomerPersonEntity } from './customer-person.entity.js';
import { IdentityDocumentTypeEntity } from './identity-document-type.entity.js';
@Entity({
  schema: 'crm',
  name: 'customer_identity_document',
  comment: 'Encrypted immutable identity revisions with a safe display mask.',
})
@Check(
  'customer_identity_document_number_mask_check',
  "(btrim((number_mask)::text) <> ''::text)",
)
@Check('customer_identity_document_revision_check', '(revision > 0)')
@Unique('customer_identity_document_customer_id_customer_person_id_c_key', [
  'customerIdentityDocumentId',
  'customerId',
  'customerPersonId',
])
@Unique('customer_identity_document_customer_person_id_revision_key', [
  'customerPersonId',
  'revision',
])
@Index('uq_customer_identity_current', { synchronize: false })
@Index('idx_customer_identity_document_timeline', { synchronize: false })
@ForeignKey(
  () => CustomerEntity,
  ['customerId'] as const,
  ['customerId'] as const,
  {
    name: 'customer_identity_document_customer_id_fkey',
    onDelete: 'RESTRICT',
    onUpdate: 'NO ACTION',
  },
)
@ForeignKey(() => UserEntity, ['createdBy'] as const, ['userId'] as const, {
  name: 'customer_identity_document_created_by_fkey',
  onDelete: 'RESTRICT',
  onUpdate: 'NO ACTION',
})
@ForeignKey(
  () => CustomerPersonEntity,
  ['customerId', 'customerPersonId'] as const,
  ['customerId', 'customerPersonId'] as const,
  {
    name: 'customer_identity_document_customer_id_customer_person_id_fkey',
    onDelete: 'RESTRICT',
    onUpdate: 'NO ACTION',
  },
)
@ForeignKey(
  () => IdentityDocumentTypeEntity,
  ['documentTypeId'] as const,
  ['identityDocumentTypeId'] as const,
  {
    name: 'customer_identity_document_document_type_id_fkey',
    onDelete: 'RESTRICT',
    onUpdate: 'NO ACTION',
  },
)
export class CustomerIdentityDocumentEntity {
  @PrimaryGeneratedColumn('identity', {
    name: 'customer_identity_document_id',
    comment: 'Customer identity document id.',
    type: 'integer',
  })
  customerIdentityDocumentId: number;

  @Column({
    name: 'customer_id',
    comment: 'Customer id.',
    type: 'integer',
    nullable: false,
  })
  customerId: number;

  @Column({
    name: 'customer_person_id',
    comment: 'Customer person id.',
    type: 'integer',
    nullable: false,
  })
  customerPersonId: number;

  @Column({
    name: 'revision',
    comment: 'Revision.',
    type: 'integer',
    nullable: false,
  })
  revision: number;

  @Column({
    name: 'is_current',
    comment: 'Is current.',
    type: 'boolean',
    nullable: false,
    default: true,
  })
  isCurrent: boolean;

  @Column({
    name: 'document_type_id',
    comment: 'Document type id.',
    type: 'integer',
    nullable: false,
  })
  documentTypeId: number;

  @Column({
    name: 'encrypted_details',
    comment: 'Encrypted details.',
    type: 'text',
    nullable: false,
  })
  encryptedDetails: string;

  @Column({
    name: 'number_mask',
    comment: 'Number mask.',
    type: 'varchar',
    length: 110,
    nullable: false,
  })
  numberMask: string;

  @Column({
    name: 'created_by',
    comment: 'Authenticated employee who created this record.',
    type: 'integer',
    nullable: false,
  })
  createdBy: number;

  @CreateDateColumn({
    name: 'created_at',
    comment: 'Server creation time.',
    type: 'timestamptz',
    nullable: false,
  })
  createdAt: Date;

  @UpdateDateColumn({
    name: 'updated_at',
    comment: 'Last lifecycle update time.',
    type: 'timestamptz',
    nullable: false,
  })
  updatedAt: Date;

  @DeleteDateColumn({
    name: 'deleted_at',
    comment:
      'Soft-deletion time; retained rows are excluded from normal reads.',
    type: 'timestamptz',
    nullable: true,
  })
  deletedAt: Date | null;
}
