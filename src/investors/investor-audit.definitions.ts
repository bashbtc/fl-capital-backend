import type { AuditEventDefinition } from '../audit/audit.types.js';
import {
  auditKeys,
  auditObject,
  auditResourceUserId,
  auditUuid,
} from '../audit/audit-input.js';
export const INVESTOR_ACTIONS = [
  'customer.investor_test_created',
  'customer.investor_test_cancelled',
  'customer.investor_test_completed',
  'customer.investor_status_changed',
  'customer.investor_document_generated',
  'customer.investor_document_viewed',
  'customer.investor_scan_attached',
  'customer.investor_scan_unlinked',
] as const;
export type InvestorAction = (typeof INVESTOR_ACTIONS)[number];
export interface InvestorAuditDetails {
  attemptId: string;
  documentId: string | null;
  fileId: string | null;
  from: boolean | null;
  to: boolean | null;
  qualifiedOn: string | null;
  previousQualifiedOn: string | null;
}
type InvestorAuditMap = {
  [Action in InvestorAction]: { 1: InvestorAuditDetails };
};
declare module '../audit/audit.types.js' {
  interface AuditActionMap extends InvestorAuditMap {}
}
export const INVESTOR_AUDIT_DEFINITIONS: readonly AuditEventDefinition[] =
  INVESTOR_ACTIONS.map((action) => ({
    action,
    payloadVersion: 1,
    resourceType: 'customer',
    actorKinds: ['user'],
    reason: 'none',
    validateResourceId: auditResourceUserId,
    parseDetails(input: unknown) {
      const value = auditObject(input);
      auditKeys(value, [
        'attemptId',
        'documentId',
        'fileId',
        'from',
        'to',
        'qualifiedOn',
        'previousQualifiedOn',
      ]);
      if (
        Object.keys(value).length !== 7 ||
        [value.from, value.to].some(
          (x) => x !== null && typeof x !== 'boolean',
        ) ||
        [value.qualifiedOn, value.previousQualifiedOn].some(
          (x) =>
            x !== null &&
            (typeof x !== 'string' || !/^\d{4}-\d{2}-\d{2}$/u.test(x)),
        )
      )
        throw new Error('Invalid investor audit details');
      return {
        ...value,
        attemptId: auditUuid(value.attemptId),
        documentId:
          value.documentId === null ? null : auditUuid(value.documentId),
        fileId: value.fileId === null ? null : auditUuid(value.fileId),
      };
    },
  }));
