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
import { CUSTOMER_PERSON_ROLES } from '../customer.types.js';
import { CustomerEntity } from './customer.entity.js';
import { UserEntity } from '../../users/entity/user.entity.js';
@Entity({
  schema: 'crm',
  name: 'customer_person',
  comment: 'A customer individual or one named company representative.',
})
@Check(
  'customer_person_first_name_check',
  "(btrim((first_name)::text) <> ''::text)",
)
@Check(
  'customer_person_middle_name_check',
  "(btrim((middle_name)::text) <> ''::text)",
)
@Check(
  'customer_person_last_name_check',
  "(btrim((last_name)::text) <> ''::text)",
)
@Check('customer_person_version_check', '(version > 0)')
@Check(
  'customer_person_check',
  '((person_role = \'representative\'::crm.customer_person_role) = (("position" IS NOT NULL) AND (authority IS NOT NULL)))',
)
@Unique('customer_person_customer_id_customer_person_id_key', [
  'customerPersonId',
  'customerId',
])
@Index('uq_customer_individual', { synchronize: false })
@Index('idx_customer_person_timeline', { synchronize: false })
@ForeignKey(
  () => CustomerEntity,
  ['customerId'] as const,
  ['customerId'] as const,
  {
    name: 'customer_person_customer_id_fkey',
    onDelete: 'RESTRICT',
    onUpdate: 'NO ACTION',
  },
)
@ForeignKey(() => UserEntity, ['createdBy'] as const, ['userId'] as const, {
  name: 'customer_person_created_by_fkey',
  onDelete: 'RESTRICT',
  onUpdate: 'NO ACTION',
})
export class CustomerPersonEntity {
  @PrimaryGeneratedColumn('identity', {
    name: 'customer_person_id',
    comment: 'Customer person id.',
    type: 'integer',
  })
  customerPersonId: number;

  @Column({
    name: 'customer_id',
    comment: 'Customer id.',
    type: 'integer',
    nullable: false,
  })
  customerId: number;

  @Column({
    name: 'person_role',
    comment: 'Person role.',
    type: 'enum',
    enum: CUSTOMER_PERSON_ROLES,
    enumName: 'customer_person_role',
    nullable: false,
  })
  personRole: (typeof CUSTOMER_PERSON_ROLES)[number];

  @Column({
    name: 'first_name',
    comment: 'First name.',
    type: 'varchar',
    length: 100,
    nullable: false,
  })
  firstName: string;

  @Column({
    name: 'middle_name',
    comment: 'Middle name.',
    type: 'varchar',
    length: 100,
    nullable: false,
  })
  middleName: string;

  @Column({
    name: 'last_name',
    comment: 'Last name.',
    type: 'varchar',
    length: 100,
    nullable: false,
  })
  lastName: string;

  @Column({
    name: 'position',
    comment: 'Position.',
    type: 'varchar',
    length: 500,
    nullable: true,
  })
  position: string | null;

  @Column({
    name: 'authority',
    comment: 'Authority.',
    type: 'varchar',
    length: 1000,
    nullable: true,
  })
  authority: string | null;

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
