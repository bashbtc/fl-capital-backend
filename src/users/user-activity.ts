import { UserError } from './users.errors.js';
import { CUSTOMER_AUDIT_ACTIONS } from '../customers/audit/customer-audit.definitions.js';
import {} from '@nestjs/common';
import { isUUID } from 'class-validator';
import { LOGIN_SESSION_ACTIVITY_TYPES } from '../sessions/login-session-activity-type.js';
import { USER_AUDIT_ACTIONS } from './audit/user-audit.definitions.js';
import { IMPERSONATION_AUDIT_ACTIONS } from '../impersonation/impersonation-audit.definitions.js';

export const USER_ACTIVITY_SOURCES = ['audit', 'session'] as const;
export type UserActivitySource = (typeof USER_ACTIVITY_SOURCES)[number];
export const USER_ACTIVITY_TYPES = [
  ...CUSTOMER_AUDIT_ACTIONS,
  ...USER_AUDIT_ACTIONS,
  ...IMPERSONATION_AUDIT_ACTIONS,
  ...LOGIN_SESSION_ACTIVITY_TYPES,
] as const;
export type UserActivityType = (typeof USER_ACTIVITY_TYPES)[number];

export interface UserActivityCursor {
  at: string;
  source: UserActivitySource;
  id: string;
}

export function encodeActivityCursor(cursor: UserActivityCursor): string {
  return Buffer.from(JSON.stringify({ v: 1, ...cursor })).toString('base64url');
}

export function decodeActivityCursor(value: string): UserActivityCursor {
  try {
    if (
      !value.length ||
      value.length > 1024 ||
      !/^[A-Za-z0-9_-]+$/u.test(value)
    )
      throw new Error();
    const decoded = JSON.parse(
      Buffer.from(value, 'base64url').toString('utf8'),
    ) as Record<string, unknown>;
    if (
      Object.keys(decoded).length !== 4 ||
      decoded.v !== 1 ||
      typeof decoded.at !== 'string' ||
      !Number.isFinite(Date.parse(decoded.at)) ||
      new Date(decoded.at).toISOString() !== decoded.at ||
      typeof decoded.id !== 'string'
    )
      throw new Error();
    if (decoded.source === 'audit') {
      if (!isUUID(decoded.id)) throw new Error();
    } else if (decoded.source === 'session') {
      if (!/^[1-9]\d*$/u.test(decoded.id) || Number(decoded.id) > 2_147_483_647)
        throw new Error();
    } else throw new Error();
    return { at: decoded.at, source: decoded.source, id: decoded.id };
  } catch {
    throw new UserError('user_activity_cursor_invalid');
  }
}
