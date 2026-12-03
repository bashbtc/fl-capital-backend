import type { AuditEventDefinition } from '../audit/audit.types.js';
import {
  auditKeys,
  auditObject,
  auditResourceUserId,
  auditUserId,
  auditUuid,
} from '../audit/audit-input.js';
import { KYC_STATES } from './kyc.types.js';
import { KYC_ERRORS } from './kyc.errors.js';

export const KYC_ACTIONS = [
  'customer.kyc_requested',
  'customer.kyc_submission_started',
  'customer.kyc_submitted',
  'customer.kyc_completed',
  'customer.kyc_failed',
  'customer.kyc_report_viewed',
  'customer.kyc_submission_resolved',
  'customer.kyc_response_received',
  'customer.kyc_response_viewed',
] as const;
export type KycAction = (typeof KYC_ACTIONS)[number];
export interface KycAuditDetails {
  checkId: string;
  personId: number;
  state: string;
  errorCode: string | null;
  exchangeId?: string;
}
type KycAuditMap = { [Action in KycAction]: { 1: KycAuditDetails } };
declare module '../audit/audit.types.js' {
  interface AuditActionMap extends KycAuditMap {}
}
export const KYC_AUDIT_DEFINITIONS: readonly AuditEventDefinition[] =
  KYC_ACTIONS.map((action) => ({
    action,
    payloadVersion: 1,
    resourceType: 'customer',
    actorKinds: [
      'customer.kyc_requested',
      'customer.kyc_report_viewed',
      'customer.kyc_submission_resolved',
      'customer.kyc_response_viewed',
    ].includes(action)
      ? ['user']
      : ['service'],
    reason: 'none',
    validateResourceId: auditResourceUserId,
    parseDetails(input: unknown) {
      const value = auditObject(input);
      const responseAction = [
        'customer.kyc_response_received',
        'customer.kyc_response_viewed',
      ].includes(action);
      auditKeys(value, [
        'checkId',
        'personId',
        'state',
        'errorCode',
        ...(responseAction ? ['exchangeId'] : []),
      ]);
      if (
        Object.keys(value).length !== (responseAction ? 5 : 4) ||
        typeof value.state !== 'string' ||
        !(KYC_STATES as readonly string[]).includes(value.state) ||
        (value.errorCode !== null &&
          (typeof value.errorCode !== 'string' ||
            !Object.hasOwn(KYC_ERRORS, value.errorCode)))
      )
        throw new Error('Invalid KYC audit details');
      return {
        checkId: auditUuid(value.checkId),
        personId: auditUserId(value.personId),
        state: value.state,
        errorCode: value.errorCode,
        ...(responseAction ? { exchangeId: auditUuid(value.exchangeId) } : {}),
      };
    },
  }));
