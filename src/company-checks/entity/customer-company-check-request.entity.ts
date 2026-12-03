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
  COMPANY_REQUEST_STATES,
  FOCUS_METHODS,
  type CompanyRequestState,
  type FocusExchange,
  type FocusFailure,
  type FocusMethod,
} from '../company-checks.types.js';
import { CustomerCompanyCheckEntity } from './customer-company-check.entity.js';

@Entity({
  schema: 'crm',
  name: 'customer_company_check_request',
  comment:
    'Durable provider work queue and immutable observations for outbound requests.',
})
@Unique('uq_company_request_method_attempt', [
  'customerCompanyCheckId',
  'method',
  'requestNumber',
])
@Unique('uq_company_request_scope', [
  'customerCompanyCheckId',
  'method',
  'customerCompanyCheckRequestId',
])
@ForeignKey(
  () => CustomerCompanyCheckEntity,
  ['customerId', 'customerCompanyCheckId'],
  ['customerId', 'customerCompanyCheckId'],
  { name: 'fk_company_request_check', onDelete: 'RESTRICT' },
)
@ForeignKey(
  () => CustomerCompanyCheckRequestEntity,
  ['customerCompanyCheckId', 'method', 'retryOfRequestId'],
  ['customerCompanyCheckId', 'method', 'customerCompanyCheckRequestId'],
  { name: 'fk_company_request_retry', onDelete: 'RESTRICT' },
)
@Index('idx_company_request_ready', { synchronize: false })
@Index('idx_company_request_history', { synchronize: false })
@Check('chk_company_request_attempts', 'request_number BETWEEN 1 AND 3')
@Check(
  'chk_company_request_response_status',
  'response_status BETWEEN 100 AND 599',
)
export class CustomerCompanyCheckRequestEntity {
  @PrimaryGeneratedColumn({
    name: 'customer_company_check_request_id',
    type: 'integer',
    comment: 'Sequential integer identifier.',
  })
  customerCompanyCheckRequestId: number;

  @Column({
    name: 'customer_id',
    type: 'integer',
    comment: 'Customer common to the check and its request.',
  })
  customerId: number;

  @Column({
    name: 'customer_company_check_id',
    type: 'integer',
    comment: 'Attempt that owns this request.',
  })
  customerCompanyCheckId: number;

  @Column({
    name: 'method',
    type: 'enum',
    comment: 'Named provider method for this request.',
    enumName: 'company_check_method',
    enum: FOCUS_METHODS,
  })
  method: FocusMethod;

  @Column({
    name: 'request_number',
    type: 'integer',
    comment: 'Attempt number for this method within the check.',
  })
  requestNumber: number;

  @Column({
    name: 'retry_of_request_id',
    type: 'integer',
    comment: 'Previous observation retried by this request.',
    nullable: true,
  })
  retryOfRequestId: number | null;

  @Column({
    name: 'state',
    type: 'enum',
    comment: 'Technical work and response state.',
    enumName: 'company_request_state',
    enum: COMPANY_REQUEST_STATES,
  })
  state: CompanyRequestState;

  @Column({
    name: 'next_attempt_at',
    type: 'timestamptz',
    comment: 'Earliest time this HTTP request may start.',
  })
  nextAttemptAt: Date;

  @Column({
    name: 'lease_until',
    type: 'timestamptz',
    comment: 'Expiry of the worker lease.',
    nullable: true,
  })
  leaseUntil: Date | null;

  @Column({
    name: 'lease_token',
    type: 'uuid',
    comment: 'Worker fencing token for this issued call.',
    nullable: true,
  })
  leaseToken: string | null;

  @Column({
    name: 'started_at',
    type: 'timestamptz',
    comment: 'Time the work was reserved for the outbound request.',
    nullable: true,
  })
  startedAt: Date | null;

  @Column({
    name: 'received_at',
    type: 'timestamptz',
    comment: 'Time an HTTP response was first observed.',
    nullable: true,
  })
  receivedAt: Date | null;

  @Column({
    name: 'outcome_recorded_at',
    type: 'timestamptz',
    comment: 'Time the response or transport outcome was committed.',
    nullable: true,
  })
  outcomeRecordedAt: Date | null;

  @Column({
    name: 'completed_at',
    type: 'timestamptz',
    comment: 'Time the request stopped being active.',
    nullable: true,
  })
  completedAt: Date | null;

  @Column({
    name: 'response_status',
    type: 'integer',
    comment: 'HTTP response status if one was observed.',
    nullable: true,
  })
  responseStatus: number | null;

  @Column({
    name: 'response_content_type',
    type: 'varchar',
    comment: 'Allowlisted response media type.',
    nullable: true,
    length: 20,
  })
  responseContentType: FocusExchange['contentType'];

  @Column({
    name: 'failure_code',
    type: 'varchar',
    comment: 'Safe technical error code.',
    nullable: true,
    length: 40,
  })
  failureCode: FocusFailure | null;

  @Column({
    name: 'truncated',
    type: 'boolean',
    comment: 'The response exceeded the decoded body bound.',
    default: false,
  })
  truncated: boolean;

  @Column({
    name: 'encrypted_response',
    type: 'text',
    select: false,
    comment:
      'Authenticated encryption of the credential-scrubbed response body.',
    nullable: true,
  })
  encryptedResponse: string | null;

  @Column({
    name: 'response_hash',
    type: 'varchar',
    comment: 'SHA-256 of the stored scrubbed response.',
    nullable: true,
    length: 64,
  })
  responseHash: string | null;

  @Column({
    name: 'accepted_for_report',
    type: 'boolean',
    comment: 'This observed outcome was accepted by the active lease.',
    default: false,
  })
  acceptedForReport: boolean;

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
