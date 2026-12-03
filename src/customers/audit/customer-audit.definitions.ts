import type { AuditEventDefinition } from '../../audit/audit.types.js';
import {
  auditKeys,
  auditObject,
  auditResourceUserId,
  auditUserId,
  auditUuid,
} from '../../audit/audit-input.js';
import {
  BANK_FIELDS,
  CUSTOMER_FIELDS,
  CUSTOMER_TYPES,
  PERSON_FIELDS,
  QUESTIONNAIRE_FIELDS,
  REVIEW_KINDS,
  REVIEW_STATES,
} from '../customer.types.js';

const shapes = {
  'customer.created': ['changedFields'],
  'customer.updated': ['changedFields'],
  'customer.type_changed': ['changedFields'],
  'customer.representative_added': ['personId'],
  'customer.representative_updated': ['personId', 'changedFields'],
  'customer.identity_document_updated': ['personId', 'documentId', 'revision'],
  'customer.pii_viewed': ['personId', 'documentId'],
  'customer.review_recorded': ['reviewId', 'kind', 'state'],
  'customer.bank_account_added': ['bankAccountId'],
  'customer.bank_account_updated': ['bankAccountId', 'changedFields'],
  'customer.questionnaire_updated': ['changedFields'],
  'customer.note_added': ['noteId'],
  'customer.audit_changes_viewed': ['eventId'],
  'customer.wallet_deleted': ['walletId'],
  'customer.wallet_added': ['walletId'],
  'customer.wallet_verified': ['walletId'],
  'customer.wallet_revoked': ['walletId'],
  'customer.document_uploaded': ['fileId'],
  // Retained definition for events from the deferred antivirus branch.
  'customer.document_checked': ['fileId', 'state'],
  'customer.document_stored': ['fileId'],
  'customer.document_downloaded': ['fileId'],
  'customer.consent_generated': ['consentId'],
  'customer.consent_viewed': ['consentId'],
  'customer.consent_signed_file_added': ['consentId', 'fileId'],
} as const;
export const CUSTOMER_AUDIT_ACTIONS = Object.freeze(
  Object.keys(shapes) as (keyof typeof shapes)[],
);
export type CustomerAuditAction = (typeof CUSTOMER_AUDIT_ACTIONS)[number];
export interface CustomerAuditDetails {
  changedFields?: string[];
  personId?: number;
  documentId?: number;
  revision?: number;
  reviewId?: number;
  bankAccountId?: number;
  noteId?: number;
  walletId?: number;
  fileId?: string;
  consentId?: string;
  eventId?: string;
  kind?: string;
  state?: string;
}
type CustomerAuditMap = {
  [Action in CustomerAuditAction]: {
    1: CustomerAuditDetails;
    2: CustomerChangeDetails;
  };
};
declare module '../../audit/audit.types.js' {
  interface AuditActionMap extends CustomerAuditMap {}
}

const fields: readonly string[] = [
  ...CUSTOMER_FIELDS,
  ...PERSON_FIELDS,
  ...QUESTIONNAIRE_FIELDS,
  ...BANK_FIELDS,
];
const originalDefinitions: readonly AuditEventDefinition[] =
  CUSTOMER_AUDIT_ACTIONS.map((action) => ({
    action,
    payloadVersion: 1,
    resourceType: 'customer',
    actorKinds: [
      'customer.document_checked',
      'customer.document_stored',
    ].includes(action)
      ? ['user', 'system']
      : ['user'],
    reason: 'none',
    validateResourceId: auditResourceUserId,
    parseDetails(input: unknown) {
      const value = auditObject(input),
        allowed: readonly string[] = shapes[action];
      auditKeys(value, allowed);
      if (Object.keys(value).length !== allowed.length)
        throw new Error('Missing customer audit field');
      const parsed: Record<string, unknown> = {};
      for (const key of allowed) {
        const item = value[key];
        if (key === 'changedFields') {
          const actionFields: readonly string[] =
            action === 'customer.representative_updated'
              ? PERSON_FIELDS
              : action === 'customer.bank_account_updated'
                ? BANK_FIELDS
                : action === 'customer.questionnaire_updated'
                  ? QUESTIONNAIRE_FIELDS
                  : [...CUSTOMER_FIELDS, 'firstName', 'middleName', 'lastName'];
          if (
            !Array.isArray(item) ||
            item.length > fields.length ||
            new Set(item).size !== item.length ||
            item.some(
              (field) =>
                typeof field !== 'string' || !actionFields.includes(field),
            )
          )
            throw new Error('Invalid customer changed fields');
          parsed[key] = item;
        } else if (key === 'fileId' || key === 'consentId' || key === 'eventId')
          parsed[key] = auditUuid(item);
        else if (key === 'kind') {
          if (
            typeof item !== 'string' ||
            !REVIEW_KINDS.includes(item as (typeof REVIEW_KINDS)[number])
          )
            throw new Error('Invalid customer review kind');
          parsed[key] = item;
        } else if (key === 'state') {
          const states: readonly string[] =
            action === 'customer.review_recorded'
              ? REVIEW_STATES
              : ['available', 'rejected'];
          if (typeof item !== 'string' || !states.includes(item))
            throw new Error('Invalid customer state');
          parsed[key] = item;
        } else parsed[key] = auditUserId(item);
      }
      return parsed;
    },
  }));

// Values are retained only for non-personal card attributes. Personal fields,
// bank details and free text retain field names only, never a second plaintext copy.
const CHANGE_FIELDS = {
  customerType: 20,
  companyName: 500,
  shortName: 500,
  kpp: 9,
  ogrn: 13,
  usesNpd: 0,
} as const;
export type CustomerAuditChange = {
  field: keyof typeof CHANGE_FIELDS;
  from: string | boolean | null;
  to: string | boolean | null;
};
export type CustomerChangeAction = CustomerAuditAction;
export interface CustomerChangeDetails extends CustomerAuditDetails {
  snapshotId?: string;
  changes: CustomerAuditChange[];
}
export function customerAuditChanges(
  before: object,
  after: object,
): CustomerAuditChange[] {
  const old = before as Record<string, unknown>,
    next = after as Record<string, unknown>;
  return (Object.keys(CHANGE_FIELDS) as CustomerAuditChange['field'][])
    .filter((field) => (old[field] ?? null) !== (next[field] ?? null))
    .map((field) => ({
      field,
      from: (old[field] ?? null) as string | boolean | null,
      to: (next[field] ?? null) as string | boolean | null,
    }));
}
const CHANGE_ACTIONS: readonly CustomerChangeAction[] = [
  'customer.created',
  'customer.updated',
  'customer.type_changed',
  'customer.representative_added',
  'customer.representative_updated',
  'customer.bank_account_added',
  'customer.bank_account_updated',
  'customer.questionnaire_updated',
  'customer.note_added',
  'customer.identity_document_updated',
  'customer.review_recorded',
  'customer.wallet_added',
  'customer.document_uploaded',
];
const changeDefinitions = originalDefinitions
  .filter((definition) =>
    CHANGE_ACTIONS.includes(definition.action as CustomerChangeAction),
  )
  .map((definition) => ({
    ...definition,
    payloadVersion: 2,
    parseDetails(input: unknown) {
      const value = auditObject(input);
      auditKeys(value, [
        ...shapes[definition.action as CustomerAuditAction],
        'changes',
        'snapshotId',
      ]);
      const baseInput = Object.fromEntries(
        shapes[definition.action as CustomerAuditAction].map((key) => [
          key,
          value[key],
        ]),
      );
      const base = definition.parseDetails(baseInput);
      const snapshotId =
        value.snapshotId === undefined
          ? undefined
          : auditUuid(value.snapshotId);
      if (
        !Array.isArray(value.changes) ||
        value.changes.length > Object.keys(CHANGE_FIELDS).length
      )
        throw new Error('Invalid customer changes');
      const seen = new Set<string>();
      const changes = value.changes.map((input: unknown) => {
        const change = auditObject(input);
        auditKeys(change, ['field', 'from', 'to']);
        const field = change.field;
        if (
          typeof field !== 'string' ||
          !Object.hasOwn(CHANGE_FIELDS, field) ||
          seen.has(field) ||
          !Array.isArray(value.changedFields) ||
          !(value.changedFields as string[]).includes(field)
        )
          throw new Error('Invalid customer change field');
        seen.add(field);
        for (const item of [change.from, change.to]) {
          if (item === null) continue;
          if (field === 'usesNpd') {
            if (typeof item !== 'boolean')
              throw new Error('Invalid customer change value');
          } else if (
            typeof item !== 'string' ||
            item.length > CHANGE_FIELDS[field as keyof typeof CHANGE_FIELDS] ||
            (field === 'customerType' &&
              !(CUSTOMER_TYPES as readonly string[]).includes(item))
          )
            throw new Error('Invalid customer change value');
        }
        if (change.from === change.to)
          throw new Error('Unchanged customer audit value');
        return { field, from: change.from, to: change.to };
      });
      return { ...base, changes, ...(snapshotId ? { snapshotId } : {}) };
    },
  }));
export const CUSTOMER_AUDIT_DEFINITIONS: readonly AuditEventDefinition[] = [
  ...originalDefinitions,
  ...changeDefinitions,
];

export interface CustomerFieldChange {
  field: string;
  from: string | number | boolean | null;
  to: string | number | boolean | null;
}
export function customerFieldChanges(
  before: object,
  after: object,
  fields: readonly string[],
): CustomerFieldChange[] {
  const old = before as Record<string, unknown>,
    next = after as Record<string, unknown>;
  return fields
    .filter((field) => (old[field] ?? null) !== (next[field] ?? null))
    .map((field) => ({
      field,
      from: (old[field] ?? null) as CustomerFieldChange['from'],
      to: (next[field] ?? null) as CustomerFieldChange['to'],
    }));
}
export function publicCustomerChanges(
  changes: readonly CustomerFieldChange[],
): CustomerAuditChange[] {
  return changes.filter((change) =>
    Object.hasOwn(CHANGE_FIELDS, change.field),
  ) as CustomerAuditChange[];
}
