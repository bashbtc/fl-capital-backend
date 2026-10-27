import {
  Check,
  Column,
  CreateDateColumn,
  DeleteDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToMany,
  OneToOne,
  PrimaryGeneratedColumn,
  type Relation,
  Unique,
} from 'typeorm';
import { UserEntity } from '../../users/entity/user.entity.js';
import { RefreshTokenEntity } from './refresh-token.entity.js';
import { LoginSessionEntity } from '../../sessions/entity/login-session.entity.js';
import {
  SESSION_REVOKE_REASONS,
  type SessionRevokeReason,
} from '../../sessions/session-revoke-reason.js';

@Entity({
  schema: 'auth',
  name: 'refresh_token_family',
  comment: 'Refresh-token rotation families bound to login sessions.',
})
@Check(
  'chk_refresh_token_family_revocation_state',
  '("revoked_at" IS NULL AND "revoke_reason" IS NULL) OR ("revoked_at" IS NOT NULL AND "revoke_reason" IS NOT NULL)',
)
@Unique('uq_refresh_token_family_link', [
  'refreshTokenFamilyId',
  'sessionUuid',
  'userId',
])
@Index('idx_refresh_token_family_active_revoked_at', ['revokedAt'], {
  where: '"deleted_at" IS NULL AND "revoked_at" IS NOT NULL',
})
export class RefreshTokenFamilyEntity {
  @PrimaryGeneratedColumn('increment', {
    name: 'refresh_token_family_id',
    type: 'integer',
    comment: 'Surrogate primary key for the refresh-token family.',
  })
  refreshTokenFamilyId: number;

  @Column({
    name: 'family_key',
    type: 'varchar',
    length: 64,
    unique: true,
    comment: 'Opaque internal identifier used by the authentication library.',
  })
  familyKey: string;

  @Index('idx_refresh_token_family_user_id')
  @Column({
    name: 'user_id',
    type: 'integer',
    comment: 'User who owns the refresh-token family.',
  })
  userId: number;

  @ManyToOne(() => UserEntity, { nullable: false, onDelete: 'NO ACTION' })
  @JoinColumn({ name: 'user_id' })
  user: Relation<UserEntity>;

  @Column({
    name: 'session_uuid',
    type: 'uuid',
    unique: true,
    comment: 'Public login-session identifier carried in access tokens.',
  })
  sessionUuid: string;

  @CreateDateColumn({
    name: 'created_at',
    type: 'timestamptz',
    comment: 'Time when the refresh-token family was created.',
  })
  createdAt: Date;

  @Column({
    name: 'expires_at',
    type: 'timestamptz',
    comment: 'Absolute deadline after which the family cannot rotate.',
  })
  @Index('idx_refresh_token_family_active_expires_at', {
    where: '"deleted_at" IS NULL',
  })
  expiresAt: Date;

  @Column({
    name: 'revoked_at',
    type: 'timestamptz',
    nullable: true,
    comment: 'Time when the complete family was revoked.',
  })
  revokedAt: Date | null;

  @Column({
    name: 'revoke_reason',
    type: 'enum',
    enum: SESSION_REVOKE_REASONS,
    enumName: 'session_revoke_reason',
    nullable: true,
    comment: 'Allowlisted reason why the family was revoked.',
  })
  revokeReason: SessionRevokeReason | null;

  @Column({
    type: 'jsonb',
    nullable: true,
    comment: 'Fixed validated access-token claims retained across rotations.',
  })
  claims: Record<string, unknown> | null;

  @DeleteDateColumn({
    name: 'deleted_at',
    type: 'timestamptz',
    nullable: true,
    comment: 'Time when the refresh-token family was soft-deleted.',
  })
  deletedAt: Date | null;

  @OneToMany(() => RefreshTokenEntity, (token) => token.family)
  refreshTokens: Relation<RefreshTokenEntity[]>;

  @OneToOne(() => LoginSessionEntity, (session) => session.refreshTokenFamily)
  loginSession: Relation<LoginSessionEntity> | null;
}
