import {
  Check,
  Column,
  CreateDateColumn,
  DeleteDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  type Relation,
  UpdateDateColumn,
} from 'typeorm';
import { UserEntity } from '../../users/entity/user.entity.js';

@Entity({
  schema: 'auth',
  name: 'mfa_authenticator',
  comment: 'Current and retired TOTP authenticators for users.',
})
@Index('uq_mfa_authenticator_active_user', ['userId'], {
  unique: true,
  where: '"deleted_at" IS NULL',
})
@Check(
  'chk_mfa_authenticator_secret_state',
  '("deleted_at" IS NULL AND "secret" IS NOT NULL) OR ("deleted_at" IS NOT NULL AND "secret" IS NULL AND "pending_secret" IS NULL AND "confirmed" = false)',
)
export class MfaAuthenticatorEntity {
  @PrimaryGeneratedColumn('increment', {
    name: 'mfa_authenticator_id',
    type: 'integer',
    comment: 'Surrogate primary key for the TOTP authenticator.',
  })
  mfaAuthenticatorId: number;

  @Column({
    name: 'user_id',
    type: 'integer',
    comment: 'User who owns this TOTP authenticator.',
  })
  userId: number;

  @ManyToOne(() => UserEntity, (user) => user.mfaAuthenticators, {
    nullable: false,
    onDelete: 'NO ACTION',
  })
  @JoinColumn({ name: 'user_id' })
  user: Relation<UserEntity>;

  @Column({
    type: 'text',
    nullable: true,
    comment: 'Encrypted active TOTP secret, scrubbed after soft deletion.',
  })
  secret: string | null;

  @Column({
    type: 'boolean',
    default: false,
    comment: 'Whether the user proved that the active authenticator works.',
  })
  confirmed: boolean;

  @Column({
    name: 'pending_secret',
    type: 'text',
    nullable: true,
    comment: 'Encrypted replacement secret awaiting confirmation.',
  })
  pendingSecret: string | null;

  @Column({
    name: 'last_used_step',
    type: 'bigint',
    nullable: true,
    comment: 'Latest accepted TOTP time step for replay protection.',
  })
  lastUsedStep: string | null;

  @CreateDateColumn({
    name: 'created_at',
    type: 'timestamptz',
    comment: 'Time when the authenticator was first enrolled.',
  })
  createdAt: Date;

  @UpdateDateColumn({
    name: 'updated_at',
    type: 'timestamptz',
    comment: 'Time when the authenticator state was last updated.',
  })
  updatedAt: Date;

  @DeleteDateColumn({
    name: 'deleted_at',
    type: 'timestamptz',
    nullable: true,
    comment: 'Time when the TOTP authenticator was soft-deleted.',
  })
  deletedAt: Date | null;
}
