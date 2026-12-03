import {
  Check,
  ForeignKey,
  Index,
  Column,
  PrimaryGeneratedColumn,
  CreateDateColumn,
  UpdateDateColumn,
  DeleteDateColumn,
  Entity,
} from 'typeorm';
import { CustomerCompanyCheckEntity } from '../../company-checks/entity/customer-company-check.entity.js';
import { REVIEW_KINDS, REVIEW_STATES } from '../customer.types.js';
import { CustomerEntity } from './customer.entity.js';
import { UserEntity } from '../../users/entity/user.entity.js';
import { CustomerPersonEntity } from './customer-person.entity.js';
import { CustomerIdentityDocumentEntity } from './customer-identity-document.entity.js';
@Entity({
  schema: 'crm',
  name: 'customer_review',
  comment:
    'Append-only evidence-based decisions tied to customer and document versions.',
})
@Check(
  'customer_review_evidence_check',
  "(btrim((evidence)::text) <> ''::text)",
)
@Check('customer_review_customer_version_check', '(customer_version > 0)')
@Check(
  'customer_review_person_version_check',
  '((person_version IS NULL) OR (person_version > 0))',
)
@Check(
  'customer_review_check',
  "((kind = 'kyc'::crm.customer_review_kind) OR (customer_person_id IS NOT NULL))",
)
@Check(
  'customer_review_check1',
  "((kind <> ALL (ARRAY['identity_document'::crm.customer_review_kind, 'representative_authority'::crm.customer_review_kind])) OR (customer_identity_document_id IS NOT NULL))",
)
@Index('idx_customer_review_timeline', { synchronize: false })
@ForeignKey(
  () => CustomerEntity,
  ['customerId'] as const,
  ['customerId'] as const,
  {
    name: 'customer_review_customer_id_fkey',
    onDelete: 'RESTRICT',
    onUpdate: 'NO ACTION',
  },
)
@ForeignKey(() => UserEntity, ['createdBy'] as const, ['userId'] as const, {
  name: 'customer_review_created_by_fkey',
  onDelete: 'RESTRICT',
  onUpdate: 'NO ACTION',
})
@ForeignKey(
  () => CustomerPersonEntity,
  ['customerId', 'customerPersonId'] as const,
  ['customerId', 'customerPersonId'] as const,
  {
    name: 'customer_review_customer_id_customer_person_id_fkey',
    onDelete: 'RESTRICT',
    onUpdate: 'NO ACTION',
  },
)
@ForeignKey(
  () => CustomerIdentityDocumentEntity,
  ['customerId', 'customerPersonId', 'customerIdentityDocumentId'] as const,
  ['customerId', 'customerPersonId', 'customerIdentityDocumentId'] as const,
  {
    name: 'customer_review_customer_id_customer_person_id_customer_id_fkey',
    onDelete: 'RESTRICT',
    onUpdate: 'NO ACTION',
  },
)
@Check(
  'chk_customer_review_company_check',
  "source_company_check_id IS NULL OR (kind='kyc' AND customer_person_id IS NULL)",
)
@ForeignKey(
  () => CustomerCompanyCheckEntity,
  ['customerId', 'sourceCompanyCheckId'],
  ['customerId', 'customerCompanyCheckId'],
  { name: 'fk_customer_review_company_check', onDelete: 'RESTRICT' },
)
export class CustomerReviewEntity {
  @Column({
    name: 'source_company_check_id',
    type: 'integer',
    nullable: true,
    comment:
      'Optional corporate registry report used as evidence in a manual KYC decision.',
  })
  sourceCompanyCheckId: number | null;

  @PrimaryGeneratedColumn('identity', {
    name: 'customer_review_id',
    comment: 'Customer review id.',
    type: 'integer',
  })
  customerReviewId: number;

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
    nullable: true,
  })
  customerPersonId: number | null;

  @Column({
    name: 'customer_identity_document_id',
    comment: 'Customer identity document id.',
    type: 'integer',
    nullable: true,
  })
  customerIdentityDocumentId: number | null;

  @Column({
    name: 'customer_version',
    comment: 'Customer version.',
    type: 'integer',
    nullable: false,
  })
  customerVersion: number;

  @Column({
    name: 'person_version',
    comment: 'Person version.',
    type: 'integer',
    nullable: true,
  })
  personVersion: number | null;

  @Column({
    name: 'kind',
    comment: 'Kind.',
    type: 'enum',
    enum: REVIEW_KINDS,
    enumName: 'customer_review_kind',
    nullable: false,
  })
  kind: (typeof REVIEW_KINDS)[number];

  @Column({
    name: 'state',
    comment: 'State.',
    type: 'enum',
    enum: REVIEW_STATES,
    enumName: 'customer_review_state',
    nullable: false,
  })
  state: (typeof REVIEW_STATES)[number];

  @Column({
    name: 'evidence',
    comment: 'Evidence.',
    type: 'varchar',
    length: 2000,
    nullable: false,
  })
  evidence: string;

  @Column({
    name: 'expires_on',
    comment: 'Expires on.',
    type: 'date',
    nullable: true,
  })
  expiresOn: string | null;

  @Column({
    name: 'right_to_stay_required',
    comment: 'Right to stay required.',
    type: 'boolean',
    nullable: false,
    default: false,
  })
  rightToStayRequired: boolean;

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
