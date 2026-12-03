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
  name: 'customer_questionnaire',
  comment: 'Customer answers; not a completed KYC decision.',
})
@Check('customer_questionnaire_version_check', '(version > 0)')
@Unique('customer_questionnaire_customer_id_key', ['customerId'])
@Index('idx_customer_questionnaire_timeline', { synchronize: false })
@ForeignKey(
  () => CustomerEntity,
  ['customerId'] as const,
  ['customerId'] as const,
  {
    name: 'customer_questionnaire_customer_id_fkey',
    onDelete: 'RESTRICT',
    onUpdate: 'NO ACTION',
  },
)
@ForeignKey(() => UserEntity, ['createdBy'] as const, ['userId'] as const, {
  name: 'customer_questionnaire_created_by_fkey',
  onDelete: 'RESTRICT',
  onUpdate: 'NO ACTION',
})
export class CustomerQuestionnaireEntity {
  @PrimaryGeneratedColumn('identity', {
    name: 'customer_questionnaire_id',
    comment: 'Customer questionnaire id.',
    type: 'integer',
  })
  customerQuestionnaireId: number;

  @Column({
    name: 'customer_id',
    comment: 'Customer id.',
    type: 'integer',
    nullable: false,
  })
  customerId: number;

  @Column({
    name: 'activity_description',
    comment: 'Activity description.',
    type: 'varchar',
    length: 4000,
    nullable: false,
    default: '',
  })
  activityDescription: string;

  @Column({
    name: 'purchase_purpose',
    comment: 'Purchase purpose.',
    type: 'varchar',
    length: 4000,
    nullable: false,
    default: '',
  })
  purchasePurpose: string;

  @Column({
    name: 'sale_purpose',
    comment: 'Sale purpose.',
    type: 'varchar',
    length: 4000,
    nullable: false,
    default: '',
  })
  salePurpose: string;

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
