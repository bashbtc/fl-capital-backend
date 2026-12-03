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
import { WALLET_NETWORKS, WALLET_STATES } from '../customer.types.js';
import { CustomerEntity } from './customer.entity.js';
import { UserEntity } from '../../users/entity/user.entity.js';
@Entity({
  schema: 'crm',
  name: 'customer_wallet',
  comment: 'Network-aware wallet addresses and evidence of ownership.',
})
@Check('customer_wallet_address_check', "(btrim((address)::text) <> ''::text)")
@Check(
  'customer_wallet_canonical_address_check',
  "(btrim((canonical_address)::text) <> ''::text)",
)
@Check('customer_wallet_label_check', "(btrim((label)::text) <> ''::text)")
@Check('customer_wallet_version_check', '(version > 0)')
@Check(
  'customer_wallet_check',
  "((ownership_status = 'verified'::crm.customer_wallet_state) = ((verified_by IS NOT NULL) AND (verified_at IS NOT NULL) AND (verification_method IS NOT NULL) AND (verification_evidence IS NOT NULL)))",
)
@Index('uq_customer_wallet_active', { synchronize: false })
@Index('idx_customer_wallet_timeline', { synchronize: false })
@ForeignKey(
  () => CustomerEntity,
  ['customerId'] as const,
  ['customerId'] as const,
  {
    name: 'customer_wallet_customer_id_fkey',
    onDelete: 'RESTRICT',
    onUpdate: 'NO ACTION',
  },
)
@ForeignKey(() => UserEntity, ['verifiedBy'] as const, ['userId'] as const, {
  name: 'customer_wallet_verified_by_fkey',
  onDelete: 'RESTRICT',
  onUpdate: 'NO ACTION',
})
@ForeignKey(() => UserEntity, ['createdBy'] as const, ['userId'] as const, {
  name: 'customer_wallet_created_by_fkey',
  onDelete: 'RESTRICT',
  onUpdate: 'NO ACTION',
})
@Unique('uq_wallet_owner_identity', ['customerId', 'customerWalletId'])
export class CustomerWalletEntity {
  @PrimaryGeneratedColumn('identity', {
    name: 'customer_wallet_id',
    comment: 'Customer wallet id.',
    type: 'integer',
  })
  customerWalletId: number;

  @Column({
    name: 'customer_id',
    comment: 'Customer id.',
    type: 'integer',
    nullable: false,
  })
  customerId: number;

  @Column({
    name: 'network',
    comment: 'Network.',
    type: 'enum',
    enum: WALLET_NETWORKS,
    enumName: 'customer_wallet_network',
    nullable: false,
  })
  network: (typeof WALLET_NETWORKS)[number];

  @Column({
    name: 'address',
    comment: 'Address.',
    type: 'varchar',
    length: 100,
    nullable: false,
  })
  address: string;

  @Column({
    name: 'canonical_address',
    comment: 'Canonical address.',
    type: 'varchar',
    length: 100,
    nullable: false,
  })
  canonicalAddress: string;

  @Column({
    name: 'label',
    comment: 'Label.',
    type: 'varchar',
    length: 200,
    nullable: false,
  })
  label: string;

  @Column({
    name: 'ownership_status',
    comment: 'Ownership status.',
    type: 'enum',
    enum: WALLET_STATES,
    enumName: 'customer_wallet_state',
    nullable: false,
    default: 'pending',
  })
  ownershipStatus: (typeof WALLET_STATES)[number];

  @Column({
    name: 'verification_method',
    comment: 'Verification method.',
    type: 'varchar',
    length: 100,
    nullable: true,
  })
  verificationMethod: string | null;

  @Column({
    name: 'verification_evidence',
    comment: 'Verification evidence.',
    type: 'varchar',
    length: 2000,
    nullable: true,
  })
  verificationEvidence: string | null;

  @Column({
    name: 'verified_by',
    comment: 'Verified by.',
    type: 'integer',
    nullable: true,
  })
  verifiedBy: number | null;

  @Column({
    name: 'verified_at',
    comment: 'Verified at.',
    type: 'timestamptz',
    nullable: true,
  })
  verifiedAt: Date | null;

  @Column({
    name: 'version',
    comment: 'Version.',
    type: 'integer',
    nullable: false,
    default: 1,
  })
  version: number;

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
