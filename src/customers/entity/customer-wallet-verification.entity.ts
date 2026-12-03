import {
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  DeleteDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  ForeignKey,
  Unique,
  Check,
} from 'typeorm';
import { CustomerEntity } from './customer.entity.js';
import { CustomerWalletEntity } from './customer-wallet.entity.js';
import { UserEntity } from '../../users/entity/user.entity.js';
import { WALLET_STATES } from '../customer.types.js';

@Entity({
  schema: 'crm',
  name: 'customer_wallet_verification',
  comment:
    'Append-only ownership evidence retained across verification and revocation.',
})
@Unique('uq_wallet_verification_version', [
  'customerId',
  'customerWalletId',
  'walletVersion',
])
@Check('chk_wallet_verification_state', "state IN ('verified','revoked')")
@Check('chk_wallet_verification_evidence', "btrim(evidence) <> ''")
@Check('chk_wallet_verification_version', 'wallet_version > 0')
@ForeignKey(() => CustomerEntity, ['customerId'], ['customerId'], {
  name: 'fk_wallet_verification_customer',
  onDelete: 'RESTRICT',
})
@ForeignKey(
  () => CustomerWalletEntity,
  ['customerId', 'customerWalletId'],
  ['customerId', 'customerWalletId'],
  { name: 'fk_wallet_verification_wallet', onDelete: 'RESTRICT' },
)
@ForeignKey(() => UserEntity, ['createdBy'], ['userId'], {
  name: 'fk_wallet_verification_author',
  onDelete: 'RESTRICT',
})
export class CustomerWalletVerificationEntity {
  @PrimaryGeneratedColumn('identity', {
    name: 'customer_wallet_verification_id',
    type: 'integer',
    comment: 'Surrogate ownership decision ID.',
  })
  customerWalletVerificationId: number;
  @Column({
    name: 'customer_id',
    type: 'integer',
    comment: 'Owning customer ID.',
  })
  customerId: number;
  @Column({
    name: 'customer_wallet_id',
    type: 'integer',
    comment: 'Wallet whose ownership was reviewed.',
  })
  customerWalletId: number;
  @Column({
    name: 'wallet_version',
    type: 'integer',
    comment: 'Wallet version produced by this decision.',
  })
  walletVersion: number;
  @Column({
    type: 'enum',
    enum: WALLET_STATES,
    enumName: 'customer_wallet_state',
    comment: 'Verified ownership or its subsequent revocation.',
  })
  state: 'verified' | 'revoked';
  @Column({
    type: 'varchar',
    length: 2000,
    comment:
      'Recorded evidence or revocation basis; never included in global audit.',
  })
  evidence: string;
  @Column({
    name: 'created_by',
    type: 'integer',
    comment: 'Real authenticated administrator who made the decision.',
  })
  createdBy: number;
  @CreateDateColumn({
    name: 'created_at',
    type: 'timestamptz',
    comment: 'Server time of the ownership decision.',
  })
  createdAt: Date;
  @UpdateDateColumn({
    name: 'updated_at',
    type: 'timestamptz',
    comment: 'Last lifecycle update time.',
  })
  updatedAt: Date;
  @DeleteDateColumn({
    name: 'deleted_at',
    type: 'timestamptz',
    nullable: true,
    comment: 'Soft-deletion time, independent of decision state.',
  })
  deletedAt: Date | null;
}
