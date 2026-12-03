import type { AuditEventDefinition } from '../../audit/audit.types.js';
import {
  auditKeys,
  auditObject,
  auditResourceUserId,
  auditUserId,
} from '../../audit/audit-input.js';

const versionedActions = [
  'customer.ownership_revision_saved',
  'customer.ownership_details_viewed',
] as const;

declare module '../../audit/audit.types.js' {
  interface AuditActionMap {
    'customer.ownership_revision_saved': { 1: { revision: number } };
    'customer.ownership_details_viewed': { 1: { revision: number } };
    'customer.ownership_evidence_viewed': { 1: Record<string, never> };
  }
}

export const OWNERSHIP_AUDIT_DEFINITIONS: readonly AuditEventDefinition[] = [
  ...versionedActions.map((action): AuditEventDefinition => ({
    action,
    payloadVersion: 1,
    resourceType: 'customer',
    actorKinds: ['user'],
    reason: 'none',
    validateResourceId: auditResourceUserId,
    parseDetails(input: unknown) {
      const value = auditObject(input);
      auditKeys(value, ['revision']);
      return { revision: auditUserId(value.revision) };
    },
  })),
  {
    action: 'customer.ownership_evidence_viewed',
    payloadVersion: 1,
    resourceType: 'customer',
    actorKinds: ['user'],
    reason: 'none',
    validateResourceId: auditResourceUserId,
    parseDetails(input: unknown) {
      auditKeys(auditObject(input), []);
      return {};
    },
  },
];
