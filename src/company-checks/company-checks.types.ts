export const FOCUS_METHODS = [
  'req',
  'egrDetails',
  'legalAnalytics',
  'bankruptcyAnalytics',
] as const;
export type FocusMethod = (typeof FOCUS_METHODS)[number];

export const COMPANY_CHECK_STATES = [
  'queued',
  'running',
  'completed',
  'partial',
  'failed',
] as const;
export type CompanyCheckState = (typeof COMPANY_CHECK_STATES)[number];
export const COMPANY_REQUEST_STATES = [
  'queued',
  'running',
  'succeeded',
  'failed',
  'skipped',
  'interrupted',
] as const;
export type CompanyRequestState = (typeof COMPANY_REQUEST_STATES)[number];

export const FOCUS_FAILURES = [
  'invalid_request',
  'access_or_limit_denied',
  'rate_limited',
  'timeout',
  'unavailable',
  'invalid_response',
  'subject_not_found',
  'subject_mismatch',
  'interrupted',
  'deadline',
] as const;
export type FocusFailure = (typeof FOCUS_FAILURES)[number];

export const FOCUS_ORIGIN = 'https://focus-api.kontur.ru';
export const FOCUS_POLICY = Object.freeze({
  version: 1,
  reportVersion: 1,
  minimumIntervalMs: 1000,
  maximumAttempts: 3,
  bodyLimit: 8 * 1024 * 1024,
  deadlineMs: 10 * 60_000,
  leaseMs: 120_000,
});

export interface CompanySnapshot {
  inn: string;
  ogrn: string;
  kpp: string | null;
  companyName: string;
  shortName: string | null;
  legalAddress: string | null;
}
export type FocusScalar = string | boolean | null;
export interface FocusMarker {
  name: string;
  value: FocusScalar;
  isActual: boolean | null;
}
export interface FocusComparison {
  field: 'inn' | 'ogrn' | 'kpp' | 'companyName' | 'shortName' | 'legalAddress';
  registryValue: string | null;
  status: 'matches' | 'differs' | 'unavailable';
}
export interface FocusReportSection {
  facts: { name: string; value: string }[];
  markers: FocusMarker[];
  comparisons: FocusComparison[];
}
export type FocusReportSections = Partial<
  Record<FocusMethod, FocusReportSection>
>;

export interface FocusExchange {
  status: number | null;
  contentType: 'application/json' | 'text/html' | 'text/plain' | 'other' | null;
  failure: FocusFailure | null;
  retryAfterMs: number | null;
  truncated: boolean;
  body: string | null;
  json: unknown;
  receivedAt: Date | null;
}
