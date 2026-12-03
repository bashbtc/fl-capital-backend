import {
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  DeleteDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  Unique,
  Check,
} from 'typeorm';

@Entity({
  schema: 'crm',
  name: 'company_check_provider_state',
  comment: 'Global Focus rate limit, UTC budget and outbound lease.',
})
@Unique('uq_company_check_provider_code', ['providerCode'])
@Check('chk_company_check_focus_only', "provider_code = 'focus'")
@Check('chk_company_check_nonnegative_count', 'reserved_request_count >= 0')
export class CompanyCheckProviderStateEntity {
  @PrimaryGeneratedColumn({
    name: 'company_check_provider_state_id',
    type: 'integer',
    comment: 'Sequential integer identifier.',
  })
  companyCheckProviderStateId: number;

  @Column({
    name: 'provider_code',
    type: 'varchar',
    comment: 'Code of the provider, not a credential.',
    length: 20,
  })
  providerCode: string;

  @Column({
    name: 'next_request_at',
    type: 'timestamptz',
    comment: 'Earliest time a new outbound request can be reserved.',
    nullable: true,
  })
  nextRequestAt: Date | null;

  @Column({
    name: 'cooldown_until',
    type: 'timestamptz',
    comment: 'Global cooldown after provider throttling.',
    nullable: true,
  })
  cooldownUntil: Date | null;

  @Column({
    name: 'lease_until',
    type: 'timestamptz',
    comment: 'Expiry of the single global provider lease.',
    nullable: true,
  })
  leaseUntil: Date | null;

  @Column({
    name: 'lease_token',
    type: 'uuid',
    comment: 'Token shared with the leased request to fence late outcomes.',
    nullable: true,
  })
  leaseToken: string | null;

  @Column({
    name: 'request_day',
    type: 'date',
    comment: 'UTC day of the current local request budget.',
    nullable: true,
  })
  requestDay: string | null;

  @Column({
    name: 'reserved_request_count',
    type: 'integer',
    comment: 'Number of requests reserved in the current UTC day.',
    default: 0,
  })
  reservedRequestCount: number;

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
