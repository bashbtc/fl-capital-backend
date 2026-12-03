import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import type { AuditActorKind } from '../../audit/audit.types.js';
import type {
  UserActivityCursor,
  UserActivitySource,
  UserActivityType,
} from '../user-activity.js';

export interface UserActivityRecord {
  id: string;
  occurredAt: Date;
  type: UserActivityType;
  source: UserActivitySource;
  subjectUserId: number;
  actorKind: AuditActorKind | null;
  actorId: string | null;
  actorUserId: number | null;
  actorDisplayName: string | null;
  effectiveDisplayName: string | null;
  effectiveUserId: number | null;
  payloadVersion: number | null;
  resourceType: string;
  resourceId: string;
  actorSessionUuid: string | null;
  impersonationSessionUuid: string | null;
  reason: string | null;
  sessionUuid: string | null;
  details: Record<string, unknown> | null;
  cursor: UserActivityCursor;
}

@Injectable()
export class UserActivityRepository {
  constructor(private readonly dataSource: DataSource) {}

  async findActivity(
    userId: number,
    cursor: UserActivityCursor | null,
    limit: number,
  ): Promise<UserActivityRecord[]> {
    const parameters: unknown[] = [userId];
    let seek = '';
    if (cursor) {
      parameters.push(cursor.at, cursor.source === 'audit' ? 2 : 1, cursor.id);
      seek = `WHERE (occurred_at, source_order, source_id COLLATE "C") < ($2::timestamptz, $3::integer, $4::text COLLATE "C")`;
    }
    parameters.push(limit);
    const rows = await this.dataSource.query<
      Array<{
        source: UserActivitySource;
        source_id: string;
        occurred_at: Date;
        type: UserActivityType;
        actor_kind: AuditActorKind | null;
        actor_id: string | null;
        actor_user_id: number | null;
        actor_display_name: string | null;
        effective_display_name: string | null;
        resource_type: string;
        resource_id: string;
        effective_user_id: number | null;
        payload_version: number | null;
        actor_session_uuid: string | null;
        impersonation_session_uuid: string | null;
        reason: string | null;
        session_uuid: string | null;
        details: Record<string, unknown> | null;
      }>
    >(
      `SELECT * FROM (
      SELECT 'audit'::text AS source, 2 AS source_order, event.event_id::text AS source_id,
        date_trunc('milliseconds', event.occurred_at) AS occurred_at, event.action AS type,
        event.actor_kind::text AS actor_kind, event.actor_id, event.actor_user_id, event.effective_user_id,
        event.payload_version, event.actor_session_uuid, event.impersonation_session_uuid, event.reason,
        NULL::uuid AS session_uuid, event.details, event.resource_type, event.resource_id,
        NULLIF(concat_ws(' ', actor.last_name, actor.first_name, actor.middle_name), '') AS actor_display_name,
        NULLIF(concat_ws(' ', effective.last_name, effective.first_name, effective.middle_name), '') AS effective_display_name
      FROM audit.event event
      LEFT JOIN auth."user" actor ON actor.user_id = event.actor_user_id AND actor.deleted_at IS NULL
      LEFT JOIN auth."user" effective ON effective.user_id = event.effective_user_id AND effective.deleted_at IS NULL
      WHERE event.deleted_at IS NULL AND (
        (event.resource_type = 'user' AND event.resource_id = $1::text)
        OR (event.impersonation_session_uuid IS NOT NULL AND (
          event.actor_user_id = $1::integer OR event.effective_user_id = $1::integer
          OR event.details->>'initiatingAdministratorId' = $1::text
        ))
      )
      UNION ALL
      SELECT 'session', 1, activity.login_session_activity_id::text,
        date_trunc('milliseconds', activity.occurred_at), activity.activity_type::text,
        NULL::text, NULL::text, NULL::integer, NULL::integer, NULL::smallint, NULL::uuid, NULL::uuid, NULL::text,
        session.session_uuid,
        jsonb_build_object('ipAddress', activity.ip_address, 'countryCode', activity.country_code,
          'region', activity.region, 'city', activity.city, 'browserName', activity.browser_name,
          'browserVersion', activity.browser_version, 'osName', activity.os_name,
          'osVersion', activity.os_version, 'deviceType', activity.device_type),
        'user', $1::text, NULL::text, NULL::text
      FROM auth.login_session_activity activity
      JOIN auth.login_session session ON session.login_session_id = activity.login_session_id AND session.deleted_at IS NULL
      WHERE session.user_id = $1::integer AND activity.deleted_at IS NULL
    ) timeline ${seek}
    ORDER BY occurred_at DESC, source_order DESC, source_id COLLATE "C" DESC LIMIT $${parameters.length}`,
      parameters,
    );
    return rows.map((row) => ({
      id: `${row.source}:${row.source_id}`,
      occurredAt: row.occurred_at,
      type: row.type,
      source: row.source,
      subjectUserId: userId,
      actorKind: row.actor_kind,
      actorId: row.actor_id,
      actorUserId: row.actor_user_id,
      actorDisplayName: row.actor_display_name,
      effectiveDisplayName: row.effective_display_name,
      effectiveUserId: row.effective_user_id,
      payloadVersion: row.payload_version,
      resourceType: row.resource_type,
      resourceId: row.resource_id,
      actorSessionUuid: row.actor_session_uuid,
      impersonationSessionUuid: row.impersonation_session_uuid,
      reason: row.reason,
      sessionUuid: row.session_uuid,
      details: row.details,
      cursor: {
        at: row.occurred_at.toISOString(),
        source: row.source,
        id: row.source_id,
      },
    }));
  }
}
