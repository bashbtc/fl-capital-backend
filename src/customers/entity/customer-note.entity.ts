import {
  Check,
  ForeignKey,
  Index,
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
  name: 'customer_note',
  comment:
    'Append-only authored customer comments, separate from audit events.',
})
@Check('customer_note_text_check', "(btrim((text)::text) <> ''::text)")
@Index('idx_customer_note_timeline', { synchronize: false })
@ForeignKey(
  () => CustomerEntity,
  ['customerId'] as const,
  ['customerId'] as const,
  {
    name: 'customer_note_customer_id_fkey',
    onDelete: 'RESTRICT',
    onUpdate: 'NO ACTION',
  },
)
@ForeignKey(() => UserEntity, ['createdBy'] as const, ['userId'] as const, {
  name: 'customer_note_created_by_fkey',
  onDelete: 'RESTRICT',
  onUpdate: 'NO ACTION',
})
export class CustomerNoteEntity {
  @PrimaryGeneratedColumn('identity', {
    name: 'customer_note_id',
    comment: 'Customer note id.',
    type: 'integer',
  })
  customerNoteId: number;

  @Column({
    name: 'customer_id',
    comment: 'Customer id.',
    type: 'integer',
    nullable: false,
  })
  customerId: number;

  @Column({
    name: 'text',
    comment: 'Text.',
    type: 'varchar',
    length: 4000,
    nullable: false,
  })
  text: string;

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
