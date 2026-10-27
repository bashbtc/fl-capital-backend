import {
  Column,
  CreateDateColumn,
  DeleteDateColumn,
  Entity,
  OneToMany,
  PrimaryGeneratedColumn,
  type Relation,
  UpdateDateColumn,
} from 'typeorm';
import { UserEntity } from './user.entity.js';
import { ROLE_CODES, type RoleCode } from '../../authorization/role-code.js';

@Entity({
  schema: 'auth',
  name: 'role',
  comment: 'Reference roles assignable to back-office users.',
})
export class RoleEntity {
  @PrimaryGeneratedColumn('increment', {
    name: 'role_id',
    type: 'integer',
    comment: 'Surrogate primary key for the role.',
  })
  roleId: number;

  @Column({
    type: 'enum',
    enum: ROLE_CODES,
    enumName: 'role_code',
    unique: true,
    comment: 'Stable application role code constrained by auth.role_code.',
  })
  code: RoleCode;

  @Column({
    type: 'varchar',
    length: 128,
    comment: 'Human-readable role name.',
  })
  name: string;

  @Column({
    type: 'text',
    nullable: true,
    comment: "Explanation of the role's intended responsibility.",
  })
  description: string | null;

  @CreateDateColumn({
    name: 'created_at',
    type: 'timestamptz',
    comment: 'Time when the role was created.',
  })
  createdAt: Date;

  @UpdateDateColumn({
    name: 'updated_at',
    type: 'timestamptz',
    comment: 'Time when the role metadata was last updated.',
  })
  updatedAt: Date;

  @DeleteDateColumn({
    name: 'deleted_at',
    type: 'timestamptz',
    nullable: true,
    comment: 'Time when the role was soft-deleted.',
  })
  deletedAt: Date | null;

  @OneToMany(() => UserEntity, (user) => user.role)
  users: Relation<UserEntity[]>;
}
