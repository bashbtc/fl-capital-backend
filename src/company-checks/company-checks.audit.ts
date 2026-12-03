import type { AuditEventDefinition } from '../audit/audit.types.js';
import {
  auditKeys,
  auditObject,
  auditResourceUserId,
  auditUserId,
} from '../audit/audit-input.js';
import {
  FOCUS_FAILURES,
  FOCUS_METHODS,
  type FocusFailure,
  type FocusMethod,
} from './company-checks.types.js';

const userActions = [
  'customer.company_check_started',
  'customer.company_check_report_viewed',
  'customer.company_check_response_viewed',
] as const;
const workerActions = [
  'customer.company_check_request_started',
  'customer.company_check_response_recorded',
  'customer.company_check_completed',
  'customer.company_check_failed',
] as const;
type Action = (typeof userActions)[number] | (typeof workerActions)[number];
interface Details {
  checkId: number;
  requestId?: number;
  method?: FocusMethod;
  failure?: FocusFailure;
  late?: boolean;
}
type CompanyAuditMap = { [Key in Action]: { 1: Details } };
declare module '../audit/audit.types.js' {
  interface AuditActionMap extends CompanyAuditMap {}
}
export const COMPANY_CHECK_AUDIT: readonly AuditEventDefinition[] = [
  ...userActions,
  ...workerActions,
].map((action) => ({
  action,
  resourceType: 'customer',
  payloadVersion: 1,
  reason: 'none',
  actorKinds: userActions.some((value) => value === action)
    ? ['user']
    : ['service'],
  validateResourceId: auditResourceUserId,
  parseDetails(input: unknown) {
    const value = auditObject(input);
    auditKeys(value, ['checkId', 'requestId', 'method', 'failure', 'late']);
    const details: Details = { checkId: auditUserId(value.checkId) };
    if (value.requestId !== undefined)
      details.requestId = auditUserId(value.requestId);
    if (value.method !== undefined) {
      if (!FOCUS_METHODS.some((method) => method === value.method))
        throw new Error('Unknown Focus method');
      details.method = value.method as FocusMethod;
    }
    if (value.failure !== undefined) {
      if (!FOCUS_FAILURES.some((failure) => failure === value.failure))
        throw new Error('Unknown Focus failure');
      details.failure = value.failure as FocusFailure;
    }
    if (value.late !== undefined) {
      if (typeof value.late !== 'boolean')
        throw new Error('Invalid Focus audit marker');
      details.late = value.late;
    }
    return { ...details };
  },
}));
