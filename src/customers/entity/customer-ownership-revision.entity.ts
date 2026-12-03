import {
  Check,
  Column,
  CreateDateColumn,
  DeleteDateColumn,
  Entity,
  ForeignKey,
  PrimaryColumn,
  Unique,
} from 'typeorm';
import { CustomerEntity } from './customer.entity.js';
import { UserEntity } from '../../users/entity/user.entity.js';

@Entity({
  schema: 'crm',
  name: 'customer_ownership_revision',
  comment: 'Immutable, encrypted ownership structures for company customers.',
})
@Unique('uq_customer_ownership_revision', ['customerId', 'revision'])
@Check('chk_customer_ownership_revision_number', 'revision > 0')
@Check('chk_customer_ownership_format_version', 'format_version > 0')
@ForeignKey(() => CustomerEntity, ['customerId'], ['customerId'], {
  name: 'fk_customer_ownership_customer',
  onDelete: 'RESTRICT',
})
@ForeignKey(() => UserEntity, ['createdBy'], ['userId'], {
  name: 'fk_customer_ownership_author',
  onDelete: 'RESTRICT',
})
export class CustomerOwnershipRevisionEntity {
  @PrimaryColumn({
    name: 'customer_ownership_revision_id',
    type: 'uuid',
    comment: 'Opaque revision ID used to bind encrypted content.',
  })
  customerOwnershipRevisionId: string;

  @Column({
    name: 'customer_id',
    type: 'integer',
    comment: 'Company customer whose ownership structure is recorded.',
  })
  customerId: number;

  @Column({
    name: 'revision',
    type: 'integer',
    comment: 'Sequential revision number scoped to this customer.',
  })
  revision: number;

  @Column({
    name: 'format_version',
    type: 'integer',
    comment: 'Plaintext snapshot schema version.',
  })
  formatVersion: number;

  @Column({
    name: 'encrypted_snapshot',
    type: 'text',
    comment:
      'Encrypted parties, relationships, beneficiary designations and evidence targets.',
  })
  encryptedSnapshot: string;

  @Column({
    name: 'created_by',
    type: 'integer',
    comment: 'Real authenticated employee who saved the revision.',
  })
  createdBy: number;

  @CreateDateColumn({
    name: 'created_at',
    type: 'timestamptz',
    comment: 'Server time when this revision was saved.',
  })
  createdAt: Date;

  @DeleteDateColumn({
    name: 'deleted_at',
    type: 'timestamptz',
    nullable: true,
    comment: 'Soft-deletion marker; this is not a revision state.',
  })
  deletedAt: Date | null;
}
