export const CUSTOMER_TYPES = [
  'individual',
  'self_employed',
  'entrepreneur',
  'company',
] as const;
export type CustomerType = (typeof CUSTOMER_TYPES)[number];
export const REVIEW_KINDS = [
  'kyc',
  'identity_document',
  'representative_authority',
  'npd',
] as const;
export const REVIEW_STATES = [
  'not_started',
  'in_review',
  'passed',
  'attention',
] as const;
export const WALLET_NETWORKS = ['TRC20', 'ERC20'] as const;
export const DOCUMENT_KINDS = [
  'consent',
  'identity',
  'charter',
  'authority',
  'other',
  'ownership',
] as const;
export type DocumentKind = (typeof DOCUMENT_KINDS)[number];
export const CUSTOMER_FIELDS = [
  'customerType',
  'email',
  'phone',
  'telegram',
  'inn',
  'companyName',
  'shortName',
  'kpp',
  'ogrn',
  'ogrnip',
  'legalAddress',
  'registrationPlace',
  'registeredAddress',
  'usesNpd',
] as const;
export const PERSON_FIELDS = [
  'firstName',
  'middleName',
  'lastName',
  'position',
  'authority',
] as const;
export const QUESTIONNAIRE_FIELDS = [
  'activityDescription',
  'purchasePurpose',
  'salePurpose',
] as const;
export const BANK_FIELDS = [
  'bank',
  'bik',
  'accountNumber',
  'correspondentAccount',
] as const;
export const IDENTITY_FIELDS = [
  'formatCode',
  'birthDate',
  'citizenship',
  'address',
  'documentTypeId',
  'number',
  'series',
  'issuedAt',
  'issuedBy',
  'issuingCountry',
  'departmentCode',
  'expiresAt',
  'rightToStayDocument',
  'rightToStayExpiresAt',
] as const;

export const CUSTOMER_PERSON_ROLES = ['individual', 'representative'] as const;
export const DOCUMENT_STATES = [
  'pending_storage',
  'available',
  'rejected',
] as const;
export const CONSENT_STATES = [
  'generated',
  'signed_uploaded',
  'revoked',
  'superseded',
] as const;
export const WALLET_STATES = [
  'pending',
  'verified',
  'rejected',
  'revoked',
] as const;
