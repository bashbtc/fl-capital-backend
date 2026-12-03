import {
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  DeleteDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  ForeignKey,
  Index,
  Unique,
  Check,
} from 'typeorm';
import {
  COMPANY_CHECK_STATES,
  FOCUS_METHODS,
  type CompanyCheckState,
  type FocusFailure,
  type FocusMethod,
} from '../company-checks.types.js';
import { CustomerEntity } from '../../customers/entity/customer.entity.js';
import { UserEntity } from '../../users/entity/user.entity.js';

@Entity({
  schema: 'crm',
  name: 'customer_company_check',
  comment: 'Versioned corporate registry checks and protected reports.',
})
@Unique('uq_company_check_request_id', ['customerId', 'requestId'])
@Unique('uq_company_check_customer_id', [
  'customerId',
  'customerCompanyCheckId',
])
@ForeignKey(() => CustomerEntity, ['customerId'], ['customerId'], {
  name: 'fk_company_check_customer',
  onDelete: 'RESTRICT',
})
@ForeignKey(() => UserEntity, ['createdBy'], ['userId'], {
  name: 'fk_company_check_actor',
  onDelete: 'RESTRICT',
})
@Index('uq_active_company_check', { synchronize: false })
@Index('idx_company_check_customer_history', { synchronize: false })
@Check(
  'chk_company_check_positive_versions',
  'customer_version > 0 AND policy_version > 0 AND report_schema_version > 0',
)
export class CustomerCompanyCheckEntity {
  @PrimaryGeneratedColumn({
    name: 'customer_company_check_id',
    type: 'integer',
    comment: 'Sequential integer identifier.',
  })
  customerCompanyCheckId: number;

  @Column({
    name: 'customer_id',
    type: 'integer',
    comment: 'Customer that owns the attempt.',
  })
  customerId: number;

  @Column({
    name: 'customer_version',
    type: 'integer',
    comment: 'Version of the customer when the snapshot was taken.',
  })
  customerVersion: number;

  @Column({
    name: 'created_by',
    type: 'integer',
    comment: 'Authenticated employee who requested the check.',
  })
  createdBy: number;

  @Column({
    name: 'request_id',
    type: 'uuid',
    comment: 'Idempotency key supplied by the caller.',
  })
  requestId: string;

  @Column({
    name: 'request_hash',
    type: 'varchar',
    comment: 'Hash of the original normalized command.',
    length: 64,
  })
  requestHash: string;

  @Column({
    name: 'policy_version',
    type: 'integer',
    comment: 'Version of the requested check policy.',
  })
  policyVersion: number;

  @Column({
    name: 'requested_methods',
    type: 'enum',
    comment: 'The provider methods chosen when the check started.',
    enumName: 'company_check_method',
    enum: FOCUS_METHODS,
    array: true,
  })
  requestedMethods: FocusMethod[];

  @Column({
    name: 'report_schema_version',
    type: 'integer',
    comment: 'Version of the normalized encrypted report format.',
  })
  reportSchemaVersion: number;

  @Column({
    name: 'state',
    type: 'enum',
    comment: 'Technical execution state, not a KYC decision.',
    enumName: 'company_check_state',
    enum: COMPANY_CHECK_STATES,
  })
  state: CompanyCheckState;

  @Column({
    name: 'encrypted_snapshot',
    type: 'text',
    comment:
      'Encrypted snapshot of the company identifiers and comparison fields.',
  })
  encryptedSnapshot: string;

  @Column({
    name: 'snapshot_hash',
    type: 'varchar',
    comment: 'SHA-256 of the canonical original snapshot.',
    length: 64,
  })
  snapshotHash: string;

  @Column({
    name: 'encrypted_report',
    type: 'text',
    comment: 'Encrypted normalized report accepted under the current lease.',
    nullable: true,
  })
  encryptedReport: string | null;

  @Column({
    name: 'started_at',
    type: 'timestamptz',
    comment: 'First outbound request start; nullable while waiting for budget.',
    nullable: true,
  })
  startedAt: Date | null;

  @Column({
    name: 'deadline_at',
    type: 'timestamptz',
    comment: 'Maximum time to finish the check after the first request.',
    nullable: true,
  })
  deadlineAt: Date | null;

  @Column({
    name: 'completed_at',
    type: 'timestamptz',
    comment: 'Time the check reached a final execution state.',
    nullable: true,
  })
  completedAt: Date | null;

  @Column({
    name: 'failure_code',
    type: 'varchar',
    comment: 'Safe technical outcome when the check did not complete fully.',
    nullable: true,
    length: 40,
  })
  failureCode: FocusFailure | null;

  @CreateDateColumn({
    name: 'created_at',
    type: 'timestamptz',
    comment: 'Time the record was created.',
  })
  createdAt: Date;

  @UpdateDateColumn({
    name: 'updated_at',
    type: 'timestamptz',
    comment: 'Time of the last lifecycle change.',
  })
  updatedAt: Date;

  @DeleteDateColumn({
    name: 'deleted_at',
    type: 'timestamptz',
    comment: 'Soft-deletion marker.',
    nullable: true,
  })
  deletedAt: Date | null;
}
