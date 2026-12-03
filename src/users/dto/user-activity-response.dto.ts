import { ApiProperty } from '@nestjs/swagger';
import {
  AUDIT_ACTOR_KINDS,
  type AuditActorKind,
} from '../../audit/audit.types.js';
import {
  USER_ACTIVITY_SOURCES,
  USER_ACTIVITY_TYPES,
  type UserActivitySource,
  type UserActivityType,
} from '../user-activity.js';

export class UserActivityResponseDto {
  @ApiProperty({
    type: String,
    example: 'audit:019535d9-3df7-79fb-b466-fa907fa17f9e',
  })
  id: string;

  @ApiProperty({ type: String, format: 'date-time' })
  occurredAt: Date;

  @ApiProperty({ enum: USER_ACTIVITY_TYPES, example: 'user.blocked' })
  type: UserActivityType;

  @ApiProperty({ enum: USER_ACTIVITY_SOURCES })
  source: UserActivitySource;

  @ApiProperty({
    type: String,
    enum: [...AUDIT_ACTOR_KINDS, null],
    nullable: true,
  })
  actorKind: AuditActorKind | null;

  @ApiProperty({ type: String, nullable: true })
  actorId: string | null;

  @ApiProperty({ type: 'integer', minimum: 1, nullable: true })
  effectiveUserId: number | null;

  @ApiProperty({ type: 'integer', minimum: 1, nullable: true })
  payloadVersion: number | null;

  @ApiProperty({ type: String })
  resourceType: string;

  @ApiProperty({ type: String })
  resourceId: string;

  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  actorSessionUuid: string | null;

  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  impersonationSessionUuid: string | null;

  @ApiProperty({ type: 'integer', minimum: 1 })
  subjectUserId: number;

  @ApiProperty({ type: String, nullable: true, maxLength: 500 })
  reason: string | null;

  @ApiProperty({ type: 'integer', minimum: 1, nullable: true })
  actorUserId: number | null;

  @ApiProperty({
    type: String,
    nullable: true,
    description:
      'Текущее отображаемое имя реального автора; historical identity определяется ID.',
  })
  actorDisplayName: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'Имя пользователя, от имени которого выполнено действие.',
  })
  effectiveDisplayName: string | null;

  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  sessionUuid: string | null;

  @ApiProperty({ type: Object, nullable: true })
  details: Record<string, unknown> | null;
}

export class UserActivityPageResponseDto {
  @ApiProperty({ type: UserActivityResponseDto, isArray: true })
  items: UserActivityResponseDto[];

  @ApiProperty({ type: String, nullable: true })
  nextCursor: string | null;
}
