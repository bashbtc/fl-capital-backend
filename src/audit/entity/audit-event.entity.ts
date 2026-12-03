import {
  Check,
  Column,
  DeleteDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
  type Relation,
} from 'typeorm';
import { UserEntity } from '../../users/entity/user.entity.js';
import { AUDIT_ACTOR_KINDS, type AuditActorKind } from '../audit.types.js';

@Entity({
  schema: 'audit',
  name: 'event',
  comment:
    'Committed cross-feature facts with trusted actor and effective-user attribution.',
})
@Index(
  'idx_event_resource_time',
  ['resourceType', 'resourceId', 'occurredAt', 'eventId'],
  { where: '"deleted_at" IS NULL' },
)
@Index(
  'idx_event_actor_time',
  ['actorKind', 'actorId', 'occurredAt', 'eventId'],
  { where: '"deleted_at" IS NULL' },
)
@Index(
  'idx_event_impersonation_time',
  ['impersonationSessionUuid', 'occurredAt', 'eventId'],
  {
    where: '"deleted_at" IS NULL AND "impersonation_session_uuid" IS NOT NULL',
  },
)
@Check('chk_event_payload_version', '"payload_version" > 0')
@Check(
  'chk_event_identifiers',
  `btrim(actor_id) <> '' AND actor_id = btrim(actor_id) AND btrim(resource_type) <> '' AND resource_type = btrim(resource_type) AND btrim(resource_id) <> '' AND resource_id = btrim(resource_id) AND btrim(request_id) <> '' AND request_id = btrim(request_id)`,
)
@Check(
  'chk_event_actor',
  `(actor_kind = 'user' AND actor_user_id IS NOT NULL AND effective_user_id IS NOT NULL AND actor_id = actor_user_id::text AND (impersonation_session_uuid IS NOT NULL OR effective_user_id = actor_user_id)) OR (actor_kind IN ('system', 'service') AND actor_user_id IS NULL)`,
)
@Check(
  'chk_event_reason',
  `reason IS NULL OR (reason = btrim(reason) AND char_length(reason) BETWEEN 8 AND 500)`,
)
@Check(
  'chk_event_details',
  `jsonb_typeof(details) = 'object' AND octet_length(details::text) <= 16384`,
)
export class AuditEventEntity {
  @PrimaryColumn({
    name: 'event_id',
    type: 'uuid',
    default: () => 'uuidv7()',
    comment:
      'UUIDv7 event identity, independent of user and resource identifiers.',
  })
  eventId: string;

  @Column({
    type: 'varchar',
    length: 100,
    comment:
      'Code-owned action name; the application registry validates membership.',
  })
  action: string;

  @Column({
    name: 'payload_version',
    type: 'smallint',
    comment: 'Version of the feature-owned action payload schema.',
  })
  payloadVersion: number;

  @Column({
    name: 'actor_kind',
    type: 'enum',
    enum: AUDIT_ACTOR_KINDS,
    enumName: 'actor_kind',
    comment: 'Identity namespace of the real human, job, or service actor.',
  })
  actorKind: AuditActorKind;

  @Column({
    name: 'actor_id',
    type: 'varchar',
    length: 200,
    comment: 'Stable real actor identity within its actor-kind namespace.',
  })
  actorId: string;

  @Column({
    name: 'actor_user_id',
    type: 'integer',
    nullable: true,
    comment: 'Actual human actor account; null for system and service actors.',
  })
  actorUserId: number | null;

  @ManyToOne(() => UserEntity, { nullable: true, onDelete: 'NO ACTION' })
  @JoinColumn({
    name: 'actor_user_id',
    foreignKeyConstraintName: 'fk_event_actor_user',
  })
  actor: Relation<UserEntity> | null;

  @Column({
    name: 'effective_user_id',
    type: 'integer',
    nullable: true,
    comment:
      'Effective account context; ordinary human actions use the real actor account.',
  })
  effectiveUserId: number | null;

  @ManyToOne(() => UserEntity, { nullable: true, onDelete: 'NO ACTION' })
  @JoinColumn({
    name: 'effective_user_id',
    foreignKeyConstraintName: 'fk_event_effective_user',
  })
  effectiveUser: Relation<UserEntity> | null;

  @Column({
    name: 'resource_type',
    type: 'varchar',
    length: 100,
    comment: 'Feature-owned kind of affected resource.',
  })
  resourceType: string;

  @Column({
    name: 'resource_id',
    type: 'varchar',
    length: 200,
    comment: 'Affected resource identity validated by its owning feature.',
  })
  resourceId: string;

  @Column({
    name: 'actor_session_uuid',
    type: 'uuid',
    nullable: true,
    comment: 'Public actor session reference, never a cookie or credential.',
  })
  actorSessionUuid: string | null;

  @Column({
    name: 'impersonation_session_uuid',
    type: 'uuid',
    nullable: true,
    comment:
      'Public impersonation lifecycle correlation reference; never a credential.',
  })
  impersonationSessionUuid: string | null;

  @Column({
    name: 'request_id',
    type: 'varchar',
    length: 128,
    comment: 'Backend-owned request or job correlation identity.',
  })
  requestId: string;

  @Column({
    type: 'varchar',
    length: 500,
    nullable: true,
    comment: 'Bounded action-specific justification, without credentials.',
  })
  reason: string | null;

  @Column({
    type: 'jsonb',
    default: {},
    comment: 'Versioned feature-allowlisted facts, excluding secret material.',
  })
  details: Record<string, unknown>;

  @Column({
    name: 'occurred_at',
    type: 'timestamptz',
    precision: 3,
    default: () => 'clock_timestamp()',
    comment:
      'Database recording time at millisecond precision, not a commit timestamp.',
  })
  occurredAt: Date;

  @DeleteDateColumn({
    name: 'deleted_at',
    type: 'timestamptz',
    nullable: true,
    comment:
      'Controlled retention marker; ordinary application access cannot change it.',
  })
  deletedAt: Date | null;
}
