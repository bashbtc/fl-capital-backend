import type { AuditEventDefinition } from '../../audit/audit.types.js';
import {
  auditKeys,
  auditObject,
  auditResourceUserId,
  auditUuid,
} from '../../audit/audit-input.js';
import { ROLE_CODES, type RoleCode } from '../../authorization/role-code.js';

export const USER_AUDIT_ACTIONS = [
  'user.created',
  'user.profile_updated',
  'user.role_changed',
  'user.blocked',
  'user.unblocked',
  'user.password_reset',
  'user.mfa_reset',
  'user.session_revoked',
] as const;
export type UserAuditAction = (typeof USER_AUDIT_ACTIONS)[number];
export const USER_PROFILE_FIELDS = [
  'firstName',
  'middleName',
  'lastName',
  'email',
] as const;
export type UserProfileField = (typeof USER_PROFILE_FIELDS)[number];
export type UserChangedField = UserProfileField | 'role';

declare module '../../audit/audit.types.js' {
  interface AuditActionMap {
    'user.created': { 1: { role: RoleCode } };
    'user.profile_updated': { 1: { changedFields: UserProfileField[] } };
    'user.role_changed': {
      1: {
        previousRole: RoleCode;
        newRole: RoleCode;
        changedFields: UserChangedField[];
      };
    };
    'user.blocked': { 1: Record<string, never> };
    'user.unblocked': { 1: Record<string, never> };
    'user.password_reset': { 1: Record<string, never> };
    'user.mfa_reset': { 1: Record<string, never> };
    'user.session_revoked': { 1: { sessionUuid: string } };
  }
}

function role(input: unknown): RoleCode {
  if (typeof input !== 'string' || !ROLE_CODES.includes(input as RoleCode))
    throw new Error('Invalid audit role');
  return input as RoleCode;
}

function fields(input: unknown, allowRole: boolean): UserChangedField[] {
  const allowed: readonly string[] = allowRole
    ? [...USER_PROFILE_FIELDS, 'role']
    : USER_PROFILE_FIELDS;
  if (
    !Array.isArray(input) ||
    input.length > allowed.length ||
    new Set(input).size !== input.length ||
    input.some((field) => typeof field !== 'string' || !allowed.includes(field))
  )
    throw new Error('Invalid audit changed fields');
  return [...input] as UserChangedField[];
}

export const USER_AUDIT_DEFINITIONS: readonly AuditEventDefinition[] =
  USER_AUDIT_ACTIONS.map((action) => ({
    action,
    payloadVersion: 1,
    resourceType: 'user',
    actorKinds:
      action === 'user.password_reset' ? ['user', 'service'] : ['user'],
    reason: ['user.blocked', 'user.unblocked', 'user.mfa_reset'].includes(
      action,
    )
      ? 'required'
      : action === 'user.password_reset'
        ? 'optional'
        : 'none',
    validateResourceId: auditResourceUserId,
    parseDetails(input: unknown) {
      const value = auditObject(input);
      if (action === 'user.created') {
        auditKeys(value, ['role']);
        return { role: role(value.role) };
      }
      if (action === 'user.profile_updated') {
        auditKeys(value, ['changedFields']);
        return { changedFields: fields(value.changedFields, false) };
      }
      if (action === 'user.role_changed') {
        auditKeys(value, ['previousRole', 'newRole', 'changedFields']);
        const previousRole = role(value.previousRole);
        const newRole = role(value.newRole);
        const changedFields = fields(value.changedFields, true);
        if (previousRole === newRole || !changedFields.includes('role'))
          throw new Error('Invalid audit role transition');
        return { previousRole, newRole, changedFields };
      }
      if (action === 'user.session_revoked') {
        auditKeys(value, ['sessionUuid']);
        return { sessionUuid: auditUuid(value.sessionUuid) };
      }
      auditKeys(value, []);
      return {};
    },
  }));
