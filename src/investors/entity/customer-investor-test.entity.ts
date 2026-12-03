import { UserEntity } from '../../users/entity/user.entity.js';
import { CustomerIdentityDocumentEntity } from '../../customers/entity/customer-identity-document.entity.js';
import { CustomerPersonEntity } from '../../customers/entity/customer-person.entity.js';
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
import { INVESTOR_TEST_STATES } from '../investors.types.js';
@Check(
  'customer_investor_test_check',
  '((attempt_number > 0) AND (version > 0))',
)
@Check(
  'customer_investor_test_encrypted_snapshot_check',
  '((length(encrypted_snapshot) >= 1) AND (length(encrypted_snapshot) <= 262144))',
)
@Check(
  'customer_investor_test_check1',
  "((state = 'completed'::crm.customer_investor_test_state) = ((decision_is_qualified IS NOT NULL) AND (decided_by IS NOT NULL) AND (decided_at IS NOT NULL) AND (completion_request_id IS NOT NULL) AND (completion_request_hash IS NOT NULL)))",
)
@Check(
  'customer_investor_test_check2',
  "((state = 'completed'::crm.customer_investor_test_state) OR ((decision_is_qualified IS NULL) AND (decided_by IS NULL) AND (decided_at IS NULL) AND (qualified_on IS NULL) AND (completion_request_id IS NULL) AND (completion_request_hash IS NULL)))",
)
@Check(
  'customer_investor_test_check3',
  '((decision_is_qualified IS TRUE) = (qualified_on IS NOT NULL))',
)
@Unique('uq_investor_test_owner', [
  'customerInvestorTestId',
  'customerId',
  'customerPersonId',
])
@Unique('uq_investor_test_customer', ['customerInvestorTestId', 'customerId'])
@Unique('uq_investor_attempt_number', ['customerId', 'attemptNumber'])
@Unique('uq_investor_creation_request', ['customerId', 'creationRequestId'])
@Index('idx_investor_test_timeline', { synchronize: false })
@ForeignKey(
  () => CustomerPersonEntity,
  ['customerId', 'customerPersonId'] as const,
  ['customerId', 'customerPersonId'] as const,
  {
    name: 'customer_investor_test_customer_id_customer_person_id_fkey',
    onDelete: 'RESTRICT',
    onUpdate: 'NO ACTION',
  },
)
@ForeignKey(
  () => CustomerIdentityDocumentEntity,
  ['customerId', 'customerPersonId', 'customerIdentityDocumentId'] as const,
  ['customerId', 'customerPersonId', 'customerIdentityDocumentId'] as const,
  {
    name: 'customer_investor_test_customer_id_customer_person_id_cust_fkey',
    onDelete: 'RESTRICT',
    onUpdate: 'NO ACTION',
  },
)
@ForeignKey(() => UserEntity, ['createdBy'] as const, ['userId'] as const, {
  name: 'customer_investor_test_created_by_fkey',
  onDelete: 'RESTRICT',
  onUpdate: 'NO ACTION',
})
@ForeignKey(() => UserEntity, ['decidedBy'] as const, ['userId'] as const, {
  name: 'customer_investor_test_decided_by_fkey',
  onDelete: 'RESTRICT',
  onUpdate: 'NO ACTION',
})
@Entity({
  schema: 'crm',
  name: 'customer_investor_test',
  comment:
    'Persistent investor workflow records; manual decisions and immutable evidence.',
})
export class CustomerInvestorTestEntity {
  @PrimaryColumn({
    name: 'customer_investor_test_id',
    type: 'uuid',
    default: () => 'uuidv7()',
    comment: 'Opaque id of this investor record.',
  })
  customerInvestorTestId: string;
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
    name: 'customer_identity_document_id',
    type: 'integer',
    nullable: false,
    comment: 'Identity revision captured at creation.',
  })
  customerIdentityDocumentId: number;
  @Column({
    name: 'attempt_number',
    type: 'integer',
    nullable: false,
    comment: 'Sequential number reserved under the customer lock.',
  })
  attemptNumber: number;
  @Column({
    name: 'creation_request_id',
    type: 'uuid',
    nullable: false,
    comment: 'Idempotency key for creating this attempt.',
  })
  creationRequestId: string;
  @Column({
    name: 'creation_request_hash',
    type: 'varchar',
    nullable: false,
    comment: 'Hash of the normalized creation request.',
    length: 64,
  })
  creationRequestHash: string;
  @Column({
    name: 'completion_request_id',
    type: 'uuid',
    nullable: true,
    comment: 'Idempotency key for the completion command.',
  })
  completionRequestId: string | null;
  @Column({
    name: 'completion_request_hash',
    type: 'varchar',
    nullable: true,
    comment: 'Hash of the completion command.',
    length: 64,
  })
  completionRequestHash: string | null;
  @Column({
    name: 'state',
    type: 'enum',
    nullable: false,
    comment: 'Draft, completed manual decision or cancelled attempt.',
    enum: INVESTOR_TEST_STATES,
    enumName: 'customer_investor_test_state',
    default: 'draft',
  })
  state: (typeof INVESTOR_TEST_STATES)[number];
  @Column({
    name: 'questionnaire_version',
    type: 'varchar',
    nullable: false,
    comment: 'Immutable question catalogue version.',
    length: 80,
  })
  questionnaireVersion: string;
  @Column({
    name: 'questionnaire_hash',
    type: 'varchar',
    nullable: false,
    comment: 'Hash of the source question catalogue.',
    length: 64,
  })
  questionnaireHash: string;
  @Column({
    name: 'encrypted_snapshot',
    type: 'text',
    nullable: false,
    comment:
      'Encrypted fields and eight actual questions; AAD binds customer and attempt.',
  })
  encryptedSnapshot: string;
  @Column({
    name: 'decision_is_qualified',
    type: 'boolean',
    nullable: true,
    comment: 'Manual checkbox value; not an automatically scored test.',
  })
  decisionIsQualified: boolean | null;
  @Column({
    name: 'qualified_on',
    type: 'date',
    nullable: true,
    comment: 'Business date selected when assigning qualified status.',
  })
  qualifiedOn: string | null;
  @Column({
    name: 'decided_by',
    type: 'integer',
    nullable: true,
    comment: 'Administrator who saved the decision.',
  })
  decidedBy: number | null;
  @Column({
    name: 'decided_at',
    type: 'timestamptz',
    nullable: true,
    comment: 'Trusted server time of the manual decision.',
  })
  decidedAt: Date | null;
  @Column({
    name: 'version',
    type: 'integer',
    nullable: false,
    comment: 'Optimistic concurrency version.',
    default: 1,
  })
  version: number;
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
