import {
  Column,
  DeleteDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  type Relation,
} from 'typeorm';
import {
  LOGIN_SESSION_ACTIVITY_TYPES,
  type LoginSessionActivityType,
} from '../login-session-activity-type.js';
import {
  SESSION_DEVICE_TYPES,
  type SessionDeviceType,
} from '../session-device-type.js';
import { LoginSessionEntity } from './login-session.entity.js';

@Entity({
  schema: 'auth',
  name: 'login_session_activity',
  comment: 'Immutable request-metadata history for a login session.',
})
@Index(
  'idx_login_session_activity_session_occurred',
  ['loginSessionId', 'occurredAt', 'loginSessionActivityId'],
  { where: '"deleted_at" IS NULL' },
)
export class LoginSessionActivityEntity {
  @PrimaryGeneratedColumn('increment', {
    name: 'login_session_activity_id',
    type: 'integer',
    comment: 'Surrogate primary key for the session activity entry.',
  })
  loginSessionActivityId: number;

  @Column({
    name: 'login_session_id',
    type: 'integer',
    comment: 'Login session that owns this activity entry.',
  })
  loginSessionId: number;

  @ManyToOne(() => LoginSessionEntity, (session) => session.activities, {
    nullable: false,
    onDelete: 'NO ACTION',
  })
  @JoinColumn({ name: 'login_session_id' })
  loginSession: Relation<LoginSessionEntity>;

  @Column({
    name: 'occurred_at',
    type: 'timestamptz',
    comment: 'Server time when the activity occurred.',
  })
  occurredAt: Date;

  @Column({
    name: 'activity_type',
    type: 'enum',
    enum: LOGIN_SESSION_ACTIVITY_TYPES,
    enumName: 'login_session_activity_type',
    comment: 'Factual source of the observed activity.',
  })
  activityType: LoginSessionActivityType;

  @Column({
    name: 'ip_address',
    type: 'inet',
    nullable: true,
    comment: 'Trusted normalized client address.',
  })
  ipAddress: string | null;

  @Column({
    name: 'country_code',
    type: 'char',
    length: 2,
    nullable: true,
    comment: 'Approximate ISO country code returned by DB-IP.',
  })
  countryCode: string | null;

  @Column({
    type: 'varchar',
    length: 128,
    nullable: true,
    comment: 'Approximate region returned by DB-IP.',
  })
  region: string | null;

  @Column({
    type: 'varchar',
    length: 128,
    nullable: true,
    comment: 'Approximate city returned by DB-IP.',
  })
  city: string | null;

  @Column({
    name: 'user_agent',
    type: 'varchar',
    length: 1024,
    nullable: true,
    comment: 'Bounded raw User-Agent retained for reparsing.',
  })
  userAgent: string | null;

  @Column({
    name: 'browser_name',
    type: 'varchar',
    length: 100,
    nullable: true,
    comment: 'Parsed browser name for display.',
  })
  browserName: string | null;

  @Column({
    name: 'browser_version',
    type: 'varchar',
    length: 50,
    nullable: true,
    comment: 'Parsed browser version for display.',
  })
  browserVersion: string | null;

  @Column({
    name: 'os_name',
    type: 'varchar',
    length: 100,
    nullable: true,
    comment: 'Parsed operating-system name for display.',
  })
  osName: string | null;

  @Column({
    name: 'os_version',
    type: 'varchar',
    length: 50,
    nullable: true,
    comment: 'Parsed operating-system version for display.',
  })
  osVersion: string | null;

  @Column({
    name: 'device_type',
    type: 'enum',
    enum: SESSION_DEVICE_TYPES,
    enumName: 'session_device_type',
    nullable: true,
    comment: 'Allowlisted client display category.',
  })
  deviceType: SessionDeviceType | null;

  @DeleteDateColumn({
    name: 'deleted_at',
    type: 'timestamptz',
    nullable: true,
    comment: 'Time when the activity entry was soft-deleted.',
  })
  deletedAt: Date | null;
}
