import { KycError } from './kyc.errors.js';
import { isUUID } from 'class-validator';

export interface KycCursor {
  at: string;
  id: string;
}
export function decodeKycCursor(
  value: string | undefined,
): KycCursor | undefined {
  if (!value) return undefined;
  try {
    if (value.length > 300) throw new Error();
    const parsed: unknown = JSON.parse(
      Buffer.from(value, 'base64url').toString(),
    );
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      !('at' in parsed) ||
      !('id' in parsed) ||
      typeof parsed.at !== 'string' ||
      typeof parsed.id !== 'string' ||
      !isUUID(parsed.id) ||
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/u.test(parsed.at) ||
      !Number.isFinite(Date.parse(parsed.at))
    )
      throw new Error();
    return { at: parsed.at, id: parsed.id };
  } catch {
    throw new KycError('kyc_cursor_invalid');
  }
}
export function kycCursor(row: {
  createdAt: Date;
  customerKycCheckId?: string;
  customerKycExchangeId?: string;
}): string {
  return Buffer.from(
    JSON.stringify({
      at: row.createdAt.toISOString(),
      id: row.customerKycExchangeId ?? row.customerKycCheckId,
    }),
  ).toString('base64url');
}
import {
  KYC_FIELDS,
  type KycField,
  type KycSnapshot,
  type KycReport,
  type KycSignal,
  type KycCheckStatus,
} from './kyc.types.js';

const PROVIDER_FIELDS: Record<KycField, string> = {
  lastName: 'LastName',
  firstName: 'FirstName',
  middleName: 'MiddleName',
  birthDate: 'BirthDate',
  series: 'Series',
  number: 'Number',
  issuedAt: 'IssueDate',
  issuedBy: 'IssuedBy',
  departmentCode: 'IssueId',
  inn: 'INN',
};
export function prepareKycSnapshot(
  person: { firstName: string; middleName: string; lastName: string },
  identity: Record<string, unknown>,
  documentTypeCode: string,
  inn: string | null,
): KycSnapshot {
  if (documentTypeCode !== 'passport')
    throw new KycError('kyc_identity_invalid');
  const country =
    typeof identity.issuingCountry === 'string'
      ? identity.issuingCountry.trim().toLocaleLowerCase('ru')
      : '';
  const russian = ['ru', 'россия', 'российская федерация'].includes(country);
  const fields: KycSnapshot['fields'] = {
    firstName: person.firstName,
    middleName: person.middleName,
    lastName: person.lastName,
  };
  for (const field of KYC_FIELDS)
    if (!(field in fields) && typeof identity[field] === 'string')
      fields[field] = identity[field] as string;
  if (inn) fields.inn = inn;
  if (russian && !fields.series && /^\d{10}$/u.test(fields.number ?? '')) {
    fields.series = fields.number!.slice(0, 4);
    fields.number = fields.number!.slice(4);
  }
  if (
    !country ||
    !fields.number ||
    !fields.birthDate ||
    (russian &&
      (!/^\d{4}$/u.test(fields.series ?? '') ||
        !/^\d{6}$/u.test(fields.number)))
  )
    throw new KycError('kyc_identity_invalid');
  return { documentType: russian ? 'PASSPORT' : 'PASSPORT_FRGN', fields };
}

function object(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}
function bounded(value: unknown): string | undefined {
  return typeof value === 'string' && value.length <= 1000 && value.trim()
    ? value.trim()
    : undefined;
}
function normalize(field: KycField, value: string): string {
  if (field === 'birthDate' || field === 'issuedAt') {
    const date = /^(\d{2})\.(\d{2})\.(\d{4})$/u.exec(value);
    if (date) return `${date[3]}-${date[2]}-${date[1]}`;
  }
  return value
    .normalize('NFKC')
    .trim()
    .toLocaleUpperCase('ru')
    .replace(
      /\s+/gu,
      field === 'number' ||
        field === 'series' ||
        field === 'departmentCode' ||
        field === 'inn'
        ? ''
        : ' ',
    );
}
function listStatus(input: unknown): KycCheckStatus {
  const item = object(input);
  if (item.status_code === 0 && item.value === true) return 'passed';
  if (item.status_code === 1 && item.value === false) return 'attention';
  if (item.status_code === 3) return 'unavailable';
  return 'not_performed';
}
export function parseBeorgReport(
  input: unknown,
  snapshot: KycSnapshot,
  documentId: string,
): KycReport {
  const root = object(input);
  if (
    root.document_id !== documentId ||
    !Array.isArray(root.documents) ||
    root.documents.length !== 1
  )
    throw new KycError('kyc_provider_response_invalid');
  const doc = object(root.documents[0]);
  if (doc.key !== 'IDENTITY' || doc.type !== snapshot.documentType)
    throw new KycError('kyc_provider_response_invalid');
  const data = object(doc.data),
    metadata = object(doc.metadata),
    verification = object(metadata.verifications),
    external = object(metadata.external_integrations),
    fraud = object(metadata.fraud_check),
    decisions = object(object(metadata.check_result).details),
    logicDecision = object(decisions.logic).status;
  const fields: KycSnapshot['fields'] = {};
  for (const field of KYC_FIELDS) {
    const value = bounded(data[PROVIDER_FIELDS[field]]);
    if (value) fields[field] = value;
  }
  const inn = bounded(object(external.inn).value);
  if (inn) fields.inn = inn;
  const checks: KycSignal[] = [
    {
      code: 'document_processing',
      status:
        logicDecision === 'Failed' || verification.status === 1
          ? 'attention'
          : logicDecision === 'Approved'
            ? 'passed'
            : logicDecision === 'Attention'
              ? 'manual_review'
              : 'not_performed',
    },
  ];
  // Beorg documents fraud=0/1. Unknown/errored responses never imply success.
  checks.push({
    code: 'fraud_check',
    status:
      metadata.fraud_check === undefined
        ? 'not_performed'
        : fraud.fraud === 1
          ? 'attention'
          : fraud.fraud === 0 && fraud.error_code === 0
            ? 'passed'
            : 'manual_review',
  });
  const passport = object(external.gosuslugi);
  checks.push({
    code: 'gosuslugi',
    status:
      snapshot.documentType !== 'PASSPORT'
        ? 'not_applicable'
        : passport.status === 1
          ? 'passed'
          : passport.status === 0
            ? 'attention'
            : passport.status === 3
              ? 'unavailable'
              : 'not_performed',
  });
  const terrorist = object(external.terrorist_extremist);
  checks.push({
    code: 'terrorist_extremist',
    status:
      terrorist.value === false
        ? 'passed'
        : terrorist.value === true
          ? 'attention'
          : 'not_performed',
  });
  for (const code of [
    'eu_sanctions',
    'un_consolidated_list',
    'ofac',
    'foreign_agent',
  ] as const)
    checks.push({ code, status: listStatus(external[code]) });
  checks.push({
    code: 'inn',
    status:
      snapshot.documentType !== 'PASSPORT'
        ? 'not_applicable'
        : inn
          ? 'passed'
          : 'not_performed',
  });
  const comparisons = KYC_FIELDS.filter(
    (field) => !!snapshot.fields[field],
  ).map((field) => ({
    field,
    status: !fields[field]
      ? ('missing' as const)
      : normalize(field, fields[field]!) ===
          normalize(field, snapshot.fields[field]!)
        ? ('matches' as const)
        : ('differs' as const),
  }));
  return {
    checks,
    comparisons,
    fields,
    snapshot: snapshot.fields,
    fraudDescription:
      bounded(fraud.status_text) ?? bounded(fraud.comment) ?? null,
  };
}
