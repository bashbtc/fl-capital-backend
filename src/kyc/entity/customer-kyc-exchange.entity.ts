import {
  Entity,
  Column,
  PrimaryColumn,
  CreateDateColumn,
  DeleteDateColumn,
  ForeignKey,
  Index,
  Check,
} from 'typeorm';
import { CustomerKycCheckEntity } from './customer-kyc-check.entity.js';

export const BEORG_OPERATIONS = ['submit', 'result'] as const;
@Entity({
  schema: 'crm',
  name: 'customer_kyc_exchange',
  comment:
    'Append-only encrypted provider responses for every KYC submission and poll.',
})
@ForeignKey(
  () => CustomerKycCheckEntity,
  ['customerKycCheckId'],
  ['customerKycCheckId'],
  {
    name: 'customer_kyc_exchange_customer_kyc_check_id_fkey',
    onDelete: 'RESTRICT',
  },
)
@Index('idx_customer_kyc_exchange_history', { synchronize: false })
@Check(
  'customer_kyc_exchange_encrypted_response_check',
  '((length(encrypted_response) >= 1) AND (length(encrypted_response) <= 16777216))',
)
@Check(
  'customer_kyc_exchange_response_status_check',
  '((response_status >= 100) AND (response_status <= 599))',
)
export class CustomerKycExchangeEntity {
  @PrimaryColumn({
    name: 'customer_kyc_exchange_id',
    type: 'uuid',
    default: () => 'uuidv7()',
    comment: 'Opaque response id used for access audit and encryption binding.',
  })
  customerKycExchangeId: string;
  @Column({
    name: 'customer_kyc_check_id',
    type: 'uuid',
    comment: 'Owning provider attempt; scopes access through its customer.',
  })
  customerKycCheckId: string;
  @Column({
    type: 'enum',
    enum: BEORG_OPERATIONS,
    enumName: 'beorg_operation',
    comment: 'Submission or result request.',
  })
  operation: (typeof BEORG_OPERATIONS)[number];
  @Column({
    name: 'response_status',
    type: 'integer',
    nullable: true,
    comment: 'Provider HTTP status, null when no response was received.',
  })
  responseStatus: number | null;
  @Column({
    name: 'error_code',
    type: 'varchar',
    length: 64,
    nullable: true,
    comment: 'Safe adapter failure code; no provider message.',
  })
  errorCode: string | null;
  @Column({
    name: 'encrypted_response',
    type: 'text',
    comment:
      'Full bounded provider exchange encrypted with an attempt-specific AAD; credentials redacted.',
  })
  encryptedResponse: string;
  @Column({
    type: 'boolean',
    default: false,
    comment: 'Response exceeded the safety limit or was interrupted.',
  })
  truncated: boolean;
  @Column({
    name: 'received_at',
    type: 'timestamptz',
    comment:
      'Local timestamp when the response or transport failure was recorded.',
  })
  receivedAt: Date;
  @CreateDateColumn({
    name: 'created_at',
    type: 'timestamptz',
    comment: 'Server journal insertion time.',
  })
  createdAt: Date;
  @DeleteDateColumn({
    name: 'deleted_at',
    type: 'timestamptz',
    comment: 'Soft-deletion time; original responses are retained.',
  })
  deletedAt: Date | null;
}
