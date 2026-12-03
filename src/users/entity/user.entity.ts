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
  PrimaryGeneratedColumn,
  type Relation,
  UpdateDateColumn,
} from 'typeorm';
import { MfaAuthenticatorEntity } from '../../auth/entity/mfa-authenticator.entity.js';
import { LoginSessionEntity } from '../../sessions/entity/login-session.entity.js';
import { RoleEntity } from './role.entity.js';
import { USER_STATUSES, type UserStatus } from '../user-status.js';

@Entity({
  schema: 'auth',
  name: 'user',
  comment: 'Back-office user accounts.',
})
@Check('chk_user_auth_version_positive', '"auth_version" > 0')
@Check(
  'chk_user_first_name_present',
  '"first_name" IS NOT NULL AND btrim("first_name") <> \'\'',
)
@Check(
  'chk_user_middle_name_present',
  '"middle_name" IS NOT NULL AND btrim("middle_name") <> \'\'',
)
@Check(
  'chk_user_last_name_present',
  '"last_name" IS NOT NULL AND btrim("last_name") <> \'\'',
)
@Check(
  'chk_user_temporary_password_state',
  '"must_change_password" = ("temporary_password_expires_at" IS NOT NULL)',
)
@Index(
  'idx_user_directory',
  ['status', 'roleId', 'lastName', 'firstName', 'middleName', 'userId'],
  { where: '"deleted_at" IS NULL' },
)
export class UserEntity {
  @PrimaryGeneratedColumn('increment', {
    name: 'user_id',
    type: 'integer',
    comment: 'Surrogate primary key for the user account.',
  })
  userId: number;

  @Index('idx_user_role_id')
  @Column({
    name: 'role_id',
    type: 'integer',
    comment: "Foreign key to the user's current role.",
  })
  roleId: number;

  @ManyToOne(() => RoleEntity, (role) => role.users, { nullable: false })
  @JoinColumn({ name: 'role_id' })
  role: Relation<RoleEntity>;

  @Column({
    type: 'varchar',
    length: 320,
    unique: true,
    comment: 'Normalized email address used to sign in.',
  })
  email: string;

  @Column({
    name: 'first_name',
    type: 'varchar',
    length: 80,
    nullable: false,
    comment: 'Required given name for the user profile after backfill.',
  })
  firstName: string;

  @Column({
    name: 'middle_name',
    type: 'varchar',
    length: 80,
    nullable: false,
    comment: 'Required middle name or patronymic after backfill.',
  })
  middleName: string;

  @Column({
    name: 'last_name',
    type: 'varchar',
    length: 80,
    nullable: false,
    comment: 'Required family name for the user profile after backfill.',
  })
  lastName: string;

  @Column({
    name: 'password_hash',
    type: 'text',
    select: false,
    comment: 'Versioned encoded Argon2id password hash.',
  })
  passwordHash: string;

  @Column({
    name: 'must_change_password',
    type: 'boolean',
    default: false,
    comment: 'Whether a temporary password must be replaced before sign-in.',
  })
  mustChangePassword: boolean;

  @Column({
    name: 'temporary_password_expires_at',
    type: 'timestamptz',
    nullable: true,
    comment: 'Expiry time of the administrator-issued temporary password.',
  })
  temporaryPasswordExpiresAt: Date | null;

  @Column({
    type: 'enum',
    enum: USER_STATUSES,
    enumName: 'user_status',
    default: 'active',
    comment: 'Account state: active, disabled, or locked.',
  })
  status: UserStatus;

  @Column({
    name: 'auth_version',
    type: 'integer',
    default: 1,
    comment: 'Credential epoch used to invalidate all existing credentials.',
  })
  authVersion: number;

  @Column({
    name: 'last_signed_in_at',
    type: 'timestamptz',
    nullable: true,
    comment: 'Time of the most recent fully completed sign-in.',
  })
  lastSignedInAt: Date | null;

  @CreateDateColumn({
    name: 'created_at',
    type: 'timestamptz',
    comment: 'Time when the account was created.',
  })
  createdAt: Date;

  @UpdateDateColumn({
    name: 'updated_at',
    type: 'timestamptz',
    comment: 'Time when the account row was last updated.',
  })
  updatedAt: Date;

  @DeleteDateColumn({
    name: 'deleted_at',
    type: 'timestamptz',
    nullable: true,
    comment: 'Time when the user account was soft-deleted.',
  })
  deletedAt: Date | null;

  @OneToMany(() => LoginSessionEntity, (session) => session.user)
  sessions: Relation<LoginSessionEntity[]>;

  @OneToMany(
    () => MfaAuthenticatorEntity,
    (authenticator) => authenticator.user,
  )
  mfaAuthenticators: Relation<MfaAuthenticatorEntity[]>;
}
