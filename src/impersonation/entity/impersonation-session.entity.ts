import {
  Check,
  Column,
  CreateDateColumn,
  DeleteDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
  type Relation,
} from 'typeorm';
import { UserEntity } from '../../users/entity/user.entity.js';
import { LoginSessionEntity } from '../../sessions/entity/login-session.entity.js';
import {
  IMPERSONATION_END_REASONS,
  type ImpersonationEndReason,
} from '../impersonation.js';

@Entity({
  schema: 'auth',
  name: 'impersonation_session',
  comment:
    'Session-bound administrator impersonation lifecycle; audit facts live in the global journal.',
})
@Index('idx_impersonation_pending_actor_session', ['actorSessionUuid'], {
  unique: true,
  where: '"returned_at" IS NULL AND "deleted_at" IS NULL',
})
@Index('idx_impersonation_active_expiry', ['expiresAt'], {
  where: '"ended_at" IS NULL AND "deleted_at" IS NULL',
})
@Check(
  'chk_impersonation_distinct_users',
  '"actor_user_id" <> "target_user_id"',
)
@Check(
  'chk_impersonation_lifetime',
  '"expires_at" > "created_at" AND "expires_at" <= "created_at" + interval \'15 minutes\'',
)
@Check(
  'chk_impersonation_end',
  '("ended_at" IS NULL AND "end_reason" IS NULL AND "returned_at" IS NULL) OR ("ended_at" IS NOT NULL AND "end_reason" IS NOT NULL)',
)
export class ImpersonationSessionEntity {
  @PrimaryColumn({
    name: 'impersonation_session_id',
    type: 'uuid',
    default: () => 'uuidv7()',
    comment: 'Public correlation identity; not a credential.',
  })
  impersonationSessionId: string;

  @Column({
    name: 'actor_user_id',
    type: 'integer',
    comment: 'Administrator who initiated the mode.',
  })
  actorUserId: number;
  @ManyToOne(() => UserEntity, { nullable: false, onDelete: 'NO ACTION' })
  @JoinColumn({
    name: 'actor_user_id',
    foreignKeyConstraintName: 'fk_impersonation_actor',
  })
  actor: Relation<UserEntity>;

  @Column({
    name: 'target_user_id',
    type: 'integer',
    comment: 'Effective regular user; never a customer or administrator.',
  })
  targetUserId: number;
  @ManyToOne(() => UserEntity, { nullable: false, onDelete: 'NO ACTION' })
  @JoinColumn({
    name: 'target_user_id',
    foreignKeyConstraintName: 'fk_impersonation_target',
  })
  target: Relation<UserEntity>;

  @Column({
    name: 'actor_session_uuid',
    type: 'uuid',
    comment:
      'Original administrator login session; its credentials are preserved.',
  })
  actorSessionUuid: string;
  @ManyToOne(() => LoginSessionEntity, {
    nullable: false,
    onDelete: 'NO ACTION',
  })
  @JoinColumn({
    name: 'actor_session_uuid',
    referencedColumnName: 'sessionUuid',
    foreignKeyConstraintName: 'fk_impersonation_actor_session',
  })
  actorSession: Relation<LoginSessionEntity>;

  @Column({
    name: 'actor_auth_version',
    type: 'integer',
    comment: 'Administrator security version at entry.',
  })
  actorAuthVersion: number;
  @Column({
    name: 'target_auth_version',
    type: 'integer',
    comment: 'Effective user security version at entry.',
  })
  targetAuthVersion: number;
  @CreateDateColumn({
    name: 'created_at',
    type: 'timestamptz',
    default: () => 'clock_timestamp()',
    comment: 'Time the mode was entered.',
  })
  createdAt: Date;
  @Column({
    name: 'expires_at',
    type: 'timestamptz',
    comment: 'Absolute deadline; refreshing authentication never extends it.',
  })
  expiresAt: Date;
  @Column({
    name: 'ended_at',
    type: 'timestamptz',
    nullable: true,
    comment: 'Terminal lifecycle time, including expiry or revocation.',
  })
  endedAt: Date | null;
  @Column({
    name: 'end_reason',
    type: 'enum',
    enum: [...IMPERSONATION_END_REASONS],
    enumName: 'impersonation_end_reason',
    nullable: true,
    comment: 'Terminal cause: manual, sign_out, expired, or revoked.',
  })
  endReason: ImpersonationEndReason | null;
  @Column({
    name: 'returned_at',
    type: 'timestamptz',
    nullable: true,
    comment:
      'Explicit acknowledgement of return to the original identity; prevents silent privilege restoration.',
  })
  returnedAt: Date | null;
  @DeleteDateColumn({
    name: 'deleted_at',
    type: 'timestamptz',
    comment:
      'Soft-deletion marker; lifecycle records are not physically deleted at runtime.',
  })
  deletedAt: Date | null;
}
