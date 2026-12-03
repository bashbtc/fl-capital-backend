import {
  Column,
  CreateDateColumn,
  DeleteDateColumn,
  Entity,
  Index,
  ForeignKey,
  PrimaryColumn,
} from 'typeorm';
import { CustomerEntity } from './customer.entity.js';
import { UserEntity } from '../../users/entity/user.entity.js';
@Entity({
  schema: 'crm',
  name: 'customer_audit_snapshot',
  comment:
    'Encrypted before/after values for separately authorized, audited history disclosure.',
})
@Index('idx_customer_audit_snapshot_owner', { synchronize: false })
@ForeignKey(
  () => CustomerEntity,
  ['customerId'] as const,
  ['customerId'] as const,
  {
    name: 'customer_audit_snapshot_customer_fkey',
    onDelete: 'RESTRICT',
    onUpdate: 'NO ACTION',
  },
)
@ForeignKey(() => UserEntity, ['createdBy'] as const, ['userId'] as const, {
  name: 'customer_audit_snapshot_author_fkey',
  onDelete: 'RESTRICT',
  onUpdate: 'NO ACTION',
})
export class CustomerAuditSnapshotEntity {
  @PrimaryColumn({
    name: 'customer_audit_snapshot_id',
    type: 'uuid',
    comment: 'Opaque snapshot reference recorded in the global audit event.',
  })
  customerAuditSnapshotId: string;
  @Column({
    name: 'customer_id',
    type: 'integer',
    comment: 'Owning customer; included in encryption associated data.',
  })
  customerId: number;
  @Column({
    name: 'encrypted_changes',
    type: 'text',
    select: false,
    comment:
      'AES-256-GCM before/after snapshot; never returned by normal activity reads.',
  })
  encryptedChanges: string;
  @Column({
    name: 'created_by',
    type: 'integer',
    comment: 'Trusted employee who executed the audited mutation.',
  })
  createdBy: number;
  @CreateDateColumn({
    name: 'created_at',
    type: 'timestamptz',
    comment: 'Server snapshot creation time.',
  })
  createdAt: Date;
  @DeleteDateColumn({
    name: 'deleted_at',
    type: 'timestamptz',
    nullable: true,
    comment: 'Soft-deletion time; normal reads exclude retained deleted rows.',
  })
  deletedAt: Date | null;
}
