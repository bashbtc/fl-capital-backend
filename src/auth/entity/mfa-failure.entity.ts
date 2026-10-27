import {
  Column,
  CreateDateColumn,
  DeleteDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  type Relation,
} from 'typeorm';
import { UserEntity } from '../../users/entity/user.entity.js';

@Entity({
  schema: 'auth',
  name: 'mfa_failure',
  comment: 'Rate-limit evidence for failed MFA attempts.',
})
@Index('idx_mfa_failure_active_user_failed_at', ['userId', 'failedAt'], {
  where: '"deleted_at" IS NULL',
})
export class MfaFailureEntity {
  @PrimaryGeneratedColumn('increment', {
    name: 'mfa_failure_id',
    type: 'integer',
    comment: 'Surrogate primary key for one failed MFA attempt.',
  })
  mfaFailureId: number;

  @Column({
    name: 'user_id',
    type: 'integer',
    comment: 'User whose MFA verification failed.',
  })
  userId: number;

  @ManyToOne(() => UserEntity, { nullable: false, onDelete: 'NO ACTION' })
  @JoinColumn({ name: 'user_id' })
  user: Relation<UserEntity>;

  @CreateDateColumn({
    name: 'failed_at',
    type: 'timestamptz',
    comment: 'Time when the failed MFA attempt was recorded.',
  })
  failedAt: Date;

  @DeleteDateColumn({
    name: 'deleted_at',
    type: 'timestamptz',
    nullable: true,
    comment: 'Time when the MFA failure record was soft-deleted.',
  })
  deletedAt: Date | null;
}
