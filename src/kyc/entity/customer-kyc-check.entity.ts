import {
  Entity,
  Column,
  PrimaryColumn,
  CreateDateColumn,
  UpdateDateColumn,
  DeleteDateColumn,
  Check,
  ForeignKey,
  Index,
} from 'typeorm';
import { KYC_STATES, type KycState, type KycSummary } from '../kyc.types.js';
import { CustomerEntity } from '../../customers/entity/customer.entity.js';
import { CustomerPersonEntity } from '../../customers/entity/customer-person.entity.js';
import { CustomerIdentityDocumentEntity } from '../../customers/entity/customer-identity-document.entity.js';
import { DocumentFileEntity } from '../../documents/entity/document-file.entity.js';
import { UserEntity } from '../../users/entity/user.entity.js';

@Entity({
  schema: 'crm',
  name: 'customer_kyc_check',
  comment:
    'Version-bound Beorg reports; a provider report never decides final customer KYC.',
})
@Check('customer_kyc_check_customer_version_check', '(customer_version > 0)')
@Check('customer_kyc_check_person_version_check', '(person_version > 0)')
@Check(
  'customer_kyc_check_encrypted_snapshot_check',
  '((length(encrypted_snapshot) >= 1) AND (length(encrypted_snapshot) <= 65536))',
)
@Check(
  'customer_kyc_check_encrypted_report_check',
  '((length(encrypted_report) >= 1) AND (length(encrypted_report) <= 65536))',
)
@Check(
  'customer_kyc_check_summary_check',
  "((jsonb_typeof(summary) = 'object'::text) AND (octet_length((summary)::text) <= 8192))",
)
@Check(
  'customer_kyc_check_check',
  "((state <> 'processing'::crm.customer_kyc_state) OR (provider_document_id IS NOT NULL))",
)
@Check(
  'customer_kyc_check_check1',
  "((state = 'completed'::crm.customer_kyc_state) = ((encrypted_report IS NOT NULL) AND (summary IS NOT NULL)))",
)
@Check(
  'customer_kyc_check_check2',
  "((state = ANY (ARRAY['completed'::crm.customer_kyc_state, 'failed'::crm.customer_kyc_state])) = (completed_at IS NOT NULL))",
)
@Index('uq_customer_kyc_active', { synchronize: false })
@Index('idx_customer_kyc_due', { synchronize: false })
@Index('idx_customer_kyc_timeline', { synchronize: false })
@Index('idx_customer_kyc_pacing', { synchronize: false })
@ForeignKey(() => CustomerEntity, ['customerId'], ['customerId'], {
  name: 'customer_kyc_check_customer_id_fkey',
  onDelete: 'RESTRICT',
})
@ForeignKey(() => UserEntity, ['createdBy'], ['userId'], {
  name: 'customer_kyc_check_created_by_fkey',
  onDelete: 'RESTRICT',
})
@ForeignKey(
  () => CustomerPersonEntity,
  ['customerId', 'customerPersonId'],
  ['customerId', 'customerPersonId'],
  {
    name: 'customer_kyc_check_customer_id_customer_person_id_fkey',
    onDelete: 'RESTRICT',
  },
)
@ForeignKey(
  () => CustomerIdentityDocumentEntity,
  ['customerId', 'customerPersonId', 'customerIdentityDocumentId'],
  ['customerId', 'customerPersonId', 'customerIdentityDocumentId'],
  {
    name: 'customer_kyc_check_customer_id_customer_person_id_customer_fkey',
    onDelete: 'RESTRICT',
  },
)
@ForeignKey(
  () => DocumentFileEntity,
  ['customerId', 'customerPersonId', 'documentFileId'],
  ['customerId', 'customerPersonId', 'documentFileId'],
  {
    name: 'customer_kyc_check_customer_id_customer_person_id_document_fkey',
    onDelete: 'RESTRICT',
  },
)
export class CustomerKycCheckEntity {
  @PrimaryColumn({
    name: 'customer_kyc_check_id',
    type: 'uuid',
    default: () => 'uuidv7()',
    comment: 'Opaque id and encryption binding of this provider attempt.',
  })
  customerKycCheckId: string;
  @Column({ name: 'customer_id', type: 'integer', comment: 'Owning customer.' })
  customerId: number;
  @Column({
    name: 'customer_person_id',
    type: 'integer',
    comment: 'Individual or company representative being checked.',
  })
  customerPersonId: number;
  @Column({
    name: 'customer_identity_document_id',
    type: 'integer',
    comment: 'Immutable identity revision used by this attempt.',
  })
  customerIdentityDocumentId: number;
  @Column({
    name: 'document_file_id',
    type: 'uuid',
    comment: 'Original passport scan belonging to the same person.',
  })
  documentFileId: string;
  @Column({
    name: 'customer_version',
    type: 'integer',
    comment: 'Customer version captured at request time.',
  })
  customerVersion: number;
  @Column({
    name: 'person_version',
    type: 'integer',
    comment: 'Person version captured at request time.',
  })
  personVersion: number;
  @Column({
    type: 'enum',
    enum: KYC_STATES,
    enumName: 'customer_kyc_state',
    default: 'queued',
    comment: 'Provider processing state, independent of final KYC decision.',
  })
  state: KycState;
  @Column({
    name: 'provider_document_id',
    type: 'varchar',
    length: 100,
    nullable: true,
    comment: 'Beorg document id; no credential or external URL.',
  })
  providerDocumentId: string | null;
  @Column({
    name: 'encrypted_snapshot',
    type: 'text',
    comment: 'Encrypted input fields; AES-GCM AAD binds them to this attempt.',
  })
  encryptedSnapshot: string;
  @Column({
    name: 'encrypted_report',
    type: 'text',
    nullable: true,
    comment: 'Encrypted allowlisted recognition and comparison values.',
  })
  encryptedReport: string | null;
  @Column({
    type: 'jsonb',
    nullable: true,
    comment: 'Safe check statuses and field names only; no personal values.',
  })
  summary: KycSummary | null;
  @Column({
    name: 'failure_code',
    type: 'varchar',
    length: 64,
    nullable: true,
    comment: 'Safe internal failure code; never a provider message.',
  })
  failureCode: string | null;
  @Column({
    name: 'created_by',
    type: 'integer',
    comment: 'Administrator who requested this attempt.',
  })
  createdBy: number;
  @CreateDateColumn({
    name: 'created_at',
    type: 'timestamptz',
    comment: 'Server creation time.',
  })
  createdAt: Date;
  @UpdateDateColumn({
    name: 'updated_at',
    type: 'timestamptz',
    comment: 'Last processing state update.',
  })
  updatedAt: Date;
  @Column({
    name: 'next_attempt_at',
    type: 'timestamptz',
    default: () => 'now()',
    comment: 'Earliest next claim time.',
  })
  nextAttemptAt: Date;
  @Column({
    name: 'last_attempt_at',
    type: 'timestamptz',
    nullable: true,
    comment: 'Global provider request pacing uses this database timestamp.',
  })
  lastAttemptAt: Date | null;
  @Column({
    name: 'lease_until',
    type: 'timestamptz',
    nullable: true,
    comment:
      'Worker lease expiry; unknown submission outcomes are never resubmitted automatically.',
  })
  leaseUntil: Date | null;
  @Column({
    name: 'completed_at',
    type: 'timestamptz',
    nullable: true,
    comment: 'Final completion or failure time.',
  })
  completedAt: Date | null;
  @DeleteDateColumn({
    name: 'deleted_at',
    type: 'timestamptz',
    comment: 'Soft-deletion time; rows and evidence are retained.',
  })
  deletedAt: Date | null;
}
