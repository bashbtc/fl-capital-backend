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
} from 'typeorm';
import {
  AUTHENTICATION_METHODS,
  type AuthenticationMethod,
} from '../../auth/authentication-method.js';
import { RefreshTokenFamilyEntity } from '../../auth/entity/refresh-token-family.entity.js';
import { UserEntity } from '../../users/entity/user.entity.js';
import {
  SESSION_DEVICE_TYPES,
  type SessionDeviceType,
} from '../session-device-type.js';
import {
  SESSION_REVOKE_REASONS,
  type SessionRevokeReason,
} from '../session-revoke-reason.js';
import { LoginSessionActivityEntity } from './login-session-activity.entity.js';

@Entity({
  schema: 'auth',
  name: 'login_session',
  comment: 'Login-session lifecycle and current client summary.',
})
@Check(
  'chk_login_session_revocation_state',
  '("revoked_at" IS NULL AND "revoke_reason" IS NULL) OR ("revoked_at" IS NOT NULL AND "revoke_reason" IS NOT NULL)',
)
@Check(
  'chk_login_session_authentication_methods',
  `"authentication_methods" = ARRAY['pwd']::auth.authentication_method[] OR "authentication_methods" = ARRAY['pwd', 'mfa']::auth.authentication_method[]`,
)
@Index('idx_login_session_active_user_last_seen', ['userId', 'lastSeenAt'], {
  where: '"revoked_at" IS NULL AND "deleted_at" IS NULL',
})
@Index(
  'idx_login_session_user_last_seen_all',
  ['userId', 'lastSeenAt', 'loginSessionId'],
  { where: '"deleted_at" IS NULL' },
)
export class LoginSessionEntity {
  @PrimaryGeneratedColumn('increment', {
    name: 'login_session_id',
    type: 'integer',
    comment: 'Surrogate primary key for the login session.',
  })
  loginSessionId: number;

  @Column({
    name: 'session_uuid',
    type: 'uuid',
    unique: true,
    comment: 'Random public session identifier carried in the JWT sid claim.',
  })
  sessionUuid: string;

  @Column({
    name: 'user_id',
    type: 'integer',
    comment: 'User who owns the login session.',
  })
  userId: number;

  @ManyToOne(() => UserEntity, (user) => user.sessions, {
    nullable: false,
    onDelete: 'NO ACTION',
  })
  @JoinColumn({ name: 'user_id' })
  user: Relation<UserEntity>;

  @Column({
    name: 'refresh_token_family_id',
    type: 'integer',
    unique: true,
    comment: 'Refresh-token family uniquely linked to this login session.',
  })
  refreshTokenFamilyId: number;

  @OneToOne(() => RefreshTokenFamilyEntity, (family) => family.loginSession, {
    nullable: false,
    onDelete: 'NO ACTION',
  })
  @JoinColumn([
    {
      name: 'refresh_token_family_id',
      referencedColumnName: 'refreshTokenFamilyId',
    },
    { name: 'session_uuid', referencedColumnName: 'sessionUuid' },
    { name: 'user_id', referencedColumnName: 'userId' },
  ])
  refreshTokenFamily: Relation<RefreshTokenFamilyEntity>;

  @Column({
    name: 'auth_version',
    type: 'integer',
    comment: "Snapshot of the user's credential epoch at sign-in.",
  })
  authVersion: number;

  @CreateDateColumn({
    name: 'created_at',
    type: 'timestamptz',
    comment: 'Time when the complete sign-in succeeded.',
  })
  createdAt: Date;

  @Column({
    name: 'last_seen_at',
    type: 'timestamptz',
    comment: 'Time of the latest throttled authenticated activity.',
  })
  lastSeenAt: Date;

  @Column({
    name: 'last_refreshed_at',
    type: 'timestamptz',
    nullable: true,
    comment: 'Time of the most recent successful refresh-token rotation.',
  })
  lastRefreshedAt: Date | null;

  @Index('idx_login_session_active_expires_at', {
    where: '"deleted_at" IS NULL',
  })
  @Column({
    name: 'expires_at',
    type: 'timestamptz',
    comment: 'Absolute session deadline shared with its refresh-token family.',
  })
  expiresAt: Date;

  @Column({
    name: 'revoked_at',
    type: 'timestamptz',
    nullable: true,
    comment: 'Time when the session was invalidated.',
  })
  revokedAt: Date | null;

  @Column({
    name: 'revoke_reason',
    type: 'enum',
    enum: SESSION_REVOKE_REASONS,
    enumName: 'session_revoke_reason',
    nullable: true,
    comment: 'Allowlisted reason why the session was revoked.',
  })
  revokeReason: SessionRevokeReason | null;

  @Column({
    name: 'sign_in_ip',
    type: 'inet',
    nullable: true,
    comment: 'Trusted normalized client address observed at sign-in.',
  })
  signInIp: string | null;

  @Column({
    name: 'sign_in_country_code',
    type: 'char',
    length: 2,
    nullable: true,
    comment: 'Approximate ISO country code derived at sign-in.',
  })
  signInCountryCode: string | null;

  @Column({
    name: 'sign_in_region',
    type: 'varchar',
    length: 128,
    nullable: true,
    comment: 'Approximate GeoIP region derived at sign-in.',
  })
  signInRegion: string | null;

  @Column({
    name: 'sign_in_city',
    type: 'varchar',
    length: 128,
    nullable: true,
    comment: 'Approximate GeoIP city derived at sign-in.',
  })
  signInCity: string | null;

  @Column({
    name: 'last_ip',
    type: 'inet',
    nullable: true,
    comment: 'Most recent trusted normalized client address.',
  })
  lastIp: string | null;

  @Column({
    name: 'last_ip_changed_at',
    type: 'timestamptz',
    nullable: true,
    comment: 'Time when the latest address last changed after sign-in.',
  })
  lastIpChangedAt: Date | null;

  @Column({
    name: 'last_user_agent',
    type: 'varchar',
    length: 1024,
    nullable: true,
    comment: 'Latest bounded raw User-Agent retained for reparsing.',
  })
  lastUserAgent: string | null;

  @Column({
    name: 'last_browser_name',
    type: 'varchar',
    length: 100,
    nullable: true,
    comment: 'Latest parsed browser name for display only.',
  })
  lastBrowserName: string | null;

  @Column({
    name: 'last_browser_version',
    type: 'varchar',
    length: 50,
    nullable: true,
    comment: 'Latest parsed browser version for display only.',
  })
  lastBrowserVersion: string | null;

  @Column({
    name: 'last_os_name',
    type: 'varchar',
    length: 100,
    nullable: true,
    comment: 'Latest parsed operating-system name for display only.',
  })
  lastOsName: string | null;

  @Column({
    name: 'last_os_version',
    type: 'varchar',
    length: 50,
    nullable: true,
    comment: 'Latest parsed operating-system version for display only.',
  })
  lastOsVersion: string | null;

  @Column({
    name: 'last_device_type',
    type: 'enum',
    enum: SESSION_DEVICE_TYPES,
    enumName: 'session_device_type',
    nullable: true,
    comment: 'Latest allowlisted client display category.',
  })
  lastDeviceType: SessionDeviceType | null;

  @Column({
    name: 'last_country_code',
    type: 'char',
    length: 2,
    nullable: true,
    comment: 'Approximate ISO country code derived from the latest public IP.',
  })
  lastCountryCode: string | null;

  @Column({
    name: 'last_region',
    type: 'varchar',
    length: 128,
    nullable: true,
    comment: 'Approximate GeoIP region for the latest public IP.',
  })
  lastRegion: string | null;

  @Column({
    name: 'last_city',
    type: 'varchar',
    length: 128,
    nullable: true,
    comment: 'Approximate GeoIP city for the latest public IP.',
  })
  lastCity: string | null;

  @Column({
    name: 'authentication_methods',
    type: 'enum',
    enum: AUTHENTICATION_METHODS,
    enumName: 'authentication_method',
    array: true,
    comment: 'Methods used at sign-in: pwd, optionally followed by mfa.',
  })
  authenticationMethods: AuthenticationMethod[];

  @DeleteDateColumn({
    name: 'deleted_at',
    type: 'timestamptz',
    nullable: true,
    comment: 'Time when the login session was soft-deleted.',
  })
  deletedAt: Date | null;

  @OneToMany(
    () => LoginSessionActivityEntity,
    (activity) => activity.loginSession,
  )
  activities: Relation<LoginSessionActivityEntity[]>;
}
