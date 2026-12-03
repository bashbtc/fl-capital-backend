import { UserEntity } from '../../users/entity/user.entity.js';
import { CustomerInvestorTestEntity } from './customer-investor-test.entity.js';
import {
  Check,
  Unique,
  Index,
  ForeignKey,
  Column,
  PrimaryColumn,
  CreateDateColumn,
  UpdateDateColumn,
  DeleteDateColumn,
  Entity,
} from 'typeorm';
import { INVESTOR_DOCUMENT_KINDS } from '../investors.types.js';
@Check(
  'customer_investor_document_check',
  '(((length(encrypted_payload) >= 1) AND (length(encrypted_payload) <= 1048576)) AND (payload_version = 1))',
)
@Check(
  'customer_investor_document_content_sha256_check',
  "((content_sha256)::text ~ '^[0-9a-f]{64}$'::text)",
)
@Unique('uq_investor_document_owner', [
  'customerInvestorDocumentId',
  'customerId',
  'customerPersonId',
  'customerInvestorTestId',
])
@Unique('uq_investor_document_kind', ['customerInvestorTestId', 'kind'])
@Index('idx_investor_document_timeline', { synchronize: false })
@ForeignKey(
  () => CustomerInvestorTestEntity,
  ['customerId', 'customerPersonId', 'customerInvestorTestId'] as const,
  ['customerId', 'customerPersonId', 'customerInvestorTestId'] as const,
  {
    name: 'customer_investor_document_customer_id_customer_person_id__fkey',
    onDelete: 'RESTRICT',
    onUpdate: 'NO ACTION',
  },
)
@ForeignKey(() => UserEntity, ['createdBy'] as const, ['userId'] as const, {
  name: 'customer_investor_document_created_by_fkey',
  onDelete: 'RESTRICT',
  onUpdate: 'NO ACTION',
})
@Entity({
  schema: 'crm',
  name: 'customer_investor_document',
  comment:
    'Persistent investor workflow records; manual decisions and immutable evidence.',
})
export class CustomerInvestorDocumentEntity {
  @PrimaryColumn({
    name: 'customer_investor_document_id',
    type: 'uuid',
    default: () => 'uuidv7()',
    comment: 'Opaque id of this investor record.',
  })
  customerInvestorDocumentId: string;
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
    comment: 'Attempt owning this immutable print artifact.',
  })
  customerInvestorTestId: string;
  @Column({
    name: 'kind',
    type: 'enum',
    nullable: false,
    comment: 'Printed form type.',
    enum: INVESTOR_DOCUMENT_KINDS,
    enumName: 'customer_investor_document_kind',
  })
  kind: (typeof INVESTOR_DOCUMENT_KINDS)[number];
  @Column({
    name: 'document_number',
    type: 'varchar',
    nullable: false,
    comment: 'Stable business document reference.',
    length: 120,
  })
  documentNumber: string;
  @Column({
    name: 'template_version',
    type: 'varchar',
    nullable: false,
    comment: 'Version of the source form.',
    length: 80,
  })
  templateVersion: string;
  @Column({
    name: 'template_hash',
    type: 'varchar',
    nullable: false,
    comment: 'Hash of the source form collection.',
    length: 64,
  })
  templateHash: string;
  @Column({
    name: 'payload_version',
    type: 'integer',
    nullable: false,
    comment: 'Encrypted payload schema version.',
    default: 1,
  })
  payloadVersion: number;
  @Column({
    name: 'encrypted_payload',
    type: 'text',
    nullable: false,
    comment:
      'Encrypted rendered HTML and template inputs; never returned in lists.',
  })
  encryptedPayload: string;
  @Column({
    name: 'content_sha256',
    type: 'varchar',
    nullable: false,
    comment: 'Hash of the original rendered HTML.',
    length: 64,
  })
  contentSha256: string;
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
