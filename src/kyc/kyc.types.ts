export const KYC_STATES = [
  'queued',
  'submitting',
  'processing',
  'completed',
  'failed',
  'uncertain',
] as const;
export type KycState = (typeof KYC_STATES)[number];
export const KYC_CHECK_CODES = [
  'document_processing',
  'fraud_check',
  'gosuslugi',
  'terrorist_extremist',
  'eu_sanctions',
  'un_consolidated_list',
  'ofac',
  'foreign_agent',
  'inn',
] as const;
export const KYC_CHECK_STATUSES = [
  'passed',
  'attention',
  'manual_review',
  'not_performed',
  'unavailable',
  'not_applicable',
] as const;
export type KycCheckStatus = (typeof KYC_CHECK_STATUSES)[number];
export interface KycSignal {
  code: (typeof KYC_CHECK_CODES)[number];
  status: KycCheckStatus;
}
export const KYC_FIELDS = [
  'lastName',
  'firstName',
  'middleName',
  'birthDate',
  'series',
  'number',
  'issuedAt',
  'issuedBy',
  'departmentCode',
  'inn',
] as const;
export type KycField = (typeof KYC_FIELDS)[number];
export interface KycComparison {
  field: KycField;
  status: 'matches' | 'differs' | 'missing';
}
export interface KycSummary {
  checks: KycSignal[];
  comparisons: KycComparison[];
}
export interface KycSnapshot {
  documentType: 'PASSPORT' | 'PASSPORT_FRGN';
  fields: Partial<Record<KycField, string>>;
}
export interface KycReport extends KycSummary {
  fields: Partial<Record<KycField, string>>;
  snapshot: KycSnapshot['fields'];
  fraudDescription: string | null;
}
