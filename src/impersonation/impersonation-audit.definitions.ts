import type { AuditEventDefinition } from '../audit/audit.types.js';
import {
  auditKeys,
  auditObject,
  auditResourceUserId,
  auditUserId,
} from '../audit/audit-input.js';

export const IMPERSONATION_AUDIT_ACTIONS = [
  'impersonation.started',
  'impersonation.ended',
  'impersonation.expired',
  'impersonation.revoked',
  'session.listed',
] as const;

declare module '../audit/audit.types.js' {
  interface AuditActionMap {
    'impersonation.started': { 1: { initiatingAdministratorId: number } };
    'impersonation.ended': {
      1: {
        initiatingAdministratorId: number;
        endReason: 'manual' | 'sign_out';
      };
    };
    'impersonation.expired': { 1: { initiatingAdministratorId: number } };
    'impersonation.revoked': { 1: { initiatingAdministratorId: number } };
    'session.listed': { 1: Record<string, never> };
  }
}

export const IMPERSONATION_AUDIT_DEFINITIONS: readonly AuditEventDefinition[] =
  IMPERSONATION_AUDIT_ACTIONS.map((action) => ({
    action,
    payloadVersion: 1,
    resourceType: 'user',
    actorKinds:
      action === 'impersonation.expired' || action === 'impersonation.revoked'
        ? ['system']
        : ['user'],
    reason: 'none',
    validateResourceId: auditResourceUserId,
    parseDetails(input) {
      const value = auditObject(input);
      if (action === 'session.listed') {
        auditKeys(value, []);
        return {};
      }
      if (action === 'impersonation.ended') {
        auditKeys(value, ['initiatingAdministratorId', 'endReason']);
        if (value.endReason !== 'manual' && value.endReason !== 'sign_out')
          throw new Error('Invalid impersonation end reason');
        return {
          initiatingAdministratorId: auditUserId(
            value.initiatingAdministratorId,
          ),
          endReason: value.endReason,
        };
      }
      auditKeys(value, ['initiatingAdministratorId']);
      return {
        initiatingAdministratorId: auditUserId(value.initiatingAdministratorId),
      };
    },
  }));
