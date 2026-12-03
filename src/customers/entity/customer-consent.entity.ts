import {
  Check,
  ForeignKey,
  Index,
  Column,
  PrimaryColumn,
  CreateDateColumn,
  UpdateDateColumn,
  DeleteDateColumn,
  Entity,
} from 'typeorm';
import { CONSENT_STATES } from '../customer.types.js';
import { CustomerIdentityDocumentEntity } from './customer-identity-document.entity.js';
import { DocumentFileEntity } from '../../documents/entity/document-file.entity.js';
import { CustomerEntity } from './customer.entity.js';
import { UserEntity } from '../../users/entity/user.entity.js';
import { CustomerPersonEntity } from './customer-person.entity.js';
@Entity({
  schema: 'crm',
  name: 'customer_consent',
  comment:
    'Versioned immutable consent snapshots; upload is not signature verification.',
})
@Check(
  'customer_consent_template_version_check',
  "(btrim((template_version)::text) <> ''::text)",
)
@Check(
  'customer_consent_template_hash_check',
  "(btrim((template_hash)::text) <> ''::text)",
)
@Check(
  'customer_consent_check',
  "((state = 'signed_uploaded'::crm.customer_consent_state) = (signed_file_id IS NOT NULL))",
)
@Index('idx_customer_consent_timeline', { synchronize: false })
@ForeignKey(
  () => CustomerIdentityDocumentEntity,
  ['customerId', 'customerPersonId', 'customerIdentityDocumentId'] as const,
  ['customerId', 'customerPersonId', 'customerIdentityDocumentId'] as const,
  {
    name: 'customer_consent_customer_id_customer_person_id_customer_i_fkey',
    onDelete: 'RESTRICT',
    onUpdate: 'NO ACTION',
  },
)
@ForeignKey(
  () => DocumentFileEntity,
  ['customerId', 'customerPersonId', 'signedFileId'] as const,
  ['customerId', 'customerPersonId', 'documentFileId'] as const,
  {
    name: 'customer_consent_customer_id_customer_person_id_signed_fil_fkey',
    onDelete: 'RESTRICT',
    onUpdate: 'NO ACTION',
  },
)
@ForeignKey(
  () => CustomerEntity,
  ['customerId'] as const,
  ['customerId'] as const,
  {
    name: 'customer_consent_customer_id_fkey',
    onDelete: 'RESTRICT',
    onUpdate: 'NO ACTION',
  },
)
@ForeignKey(() => UserEntity, ['createdBy'] as const, ['userId'] as const, {
  name: 'customer_consent_created_by_fkey',
  onDelete: 'RESTRICT',
  onUpdate: 'NO ACTION',
})
@ForeignKey(
  () => CustomerPersonEntity,
  ['customerId', 'customerPersonId'] as const,
  ['customerId', 'customerPersonId'] as const,
  {
    name: 'customer_consent_customer_id_customer_person_id_fkey',
    onDelete: 'RESTRICT',
    onUpdate: 'NO ACTION',
  },
)
export class CustomerConsentEntity {
  @PrimaryColumn({
    name: 'customer_consent_id',
    type: 'uuid',
    default: () => 'uuidv7()',
    comment: 'Customer consent id.',
  })
  customerConsentId: string;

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
    name: 'customer_identity_document_id',
    comment: 'Customer identity document id.',
    type: 'integer',
    nullable: false,
  })
  customerIdentityDocumentId: number;

  @Column({
    name: 'template_version',
    comment: 'Template version.',
    type: 'varchar',
    length: 100,
    nullable: false,
  })
  templateVersion: string;

  @Column({
    name: 'template_hash',
    comment: 'Template hash.',
    type: 'varchar',
    length: 64,
    nullable: false,
  })
  templateHash: string;

  @Column({
    name: 'placeholder',
    comment: 'Placeholder.',
    type: 'boolean',
    nullable: false,
    default: true,
  })
  placeholder: boolean;

  @Column({
    name: 'encrypted_snapshot',
    comment: 'Encrypted snapshot.',
    type: 'text',
    nullable: false,
  })
  encryptedSnapshot: string;

  @Column({
    name: 'state',
    comment: 'State.',
    type: 'enum',
    enum: CONSENT_STATES,
    enumName: 'customer_consent_state',
    nullable: false,
    default: 'generated',
  })
  state: (typeof CONSENT_STATES)[number];

  @Column({
    name: 'signed_file_id',
    comment: 'Signed file id.',
    type: 'uuid',
    nullable: true,
  })
  signedFileId: string | null;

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
