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
import { CustomerEntity } from './customer.entity.js';
import { UserEntity } from '../../users/entity/user.entity.js';
@Entity({
  schema: 'crm',
  name: 'customer_bank_account',
  comment:
    'Company bank details, stored as strings to preserve leading zeroes.',
})
@Check('customer_bank_account_bank_check', "(btrim((bank)::text) <> ''::text)")
@Check('customer_bank_account_bik_check', "(btrim((bik)::text) <> ''::text)")
@Check(
  'customer_bank_account_account_number_check',
  "(btrim((account_number)::text) <> ''::text)",
)
@Check(
  'customer_bank_account_correspondent_account_check',
  "(btrim((correspondent_account)::text) <> ''::text)",
)
@Check('customer_bank_account_version_check', '(version > 0)')
@Check('customer_bank_account_bik_check1', "((bik)::text ~ '^[0-9]{9}$'::text)")
@Check(
  'customer_bank_account_account_number_check1',
  "((account_number)::text ~ '^[0-9]{20}$'::text)",
)
@Check(
  'customer_bank_account_correspondent_account_check1',
  "((correspondent_account)::text ~ '^[0-9]{20}$'::text)",
)
@Unique('customer_bank_account_customer_id_account_number_key', [
  'customerId',
  'accountNumber',
])
@Index('idx_customer_bank_account_timeline', { synchronize: false })
@ForeignKey(
  () => CustomerEntity,
  ['customerId'] as const,
  ['customerId'] as const,
  {
    name: 'customer_bank_account_customer_id_fkey',
    onDelete: 'RESTRICT',
    onUpdate: 'NO ACTION',
  },
)
@ForeignKey(() => UserEntity, ['createdBy'] as const, ['userId'] as const, {
  name: 'customer_bank_account_created_by_fkey',
  onDelete: 'RESTRICT',
  onUpdate: 'NO ACTION',
})
export class CustomerBankAccountEntity {
  @PrimaryGeneratedColumn('identity', {
    name: 'customer_bank_account_id',
    comment: 'Customer bank account id.',
    type: 'integer',
  })
  customerBankAccountId: number;

  @Column({
    name: 'customer_id',
    comment: 'Customer id.',
    type: 'integer',
    nullable: false,
  })
  customerId: number;

  @Column({
    name: 'bank',
    comment: 'Bank.',
    type: 'varchar',
    length: 500,
    nullable: false,
  })
  bank: string;

  @Column({
    name: 'bik',
    comment: 'Bik.',
    type: 'varchar',
    length: 9,
    nullable: false,
  })
  bik: string;

  @Column({
    name: 'account_number',
    comment: 'Account number.',
    type: 'varchar',
    length: 20,
    nullable: false,
  })
  accountNumber: string;

  @Column({
    name: 'correspondent_account',
    comment: 'Correspondent account.',
    type: 'varchar',
    length: 20,
    nullable: false,
  })
  correspondentAccount: string;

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
