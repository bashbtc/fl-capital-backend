import {
  ApplicationError,
  type ErrorDefinition,
  type FieldIssue,
} from '../errors/application-error.js';

export const KYC_ERRORS = {
  kyc_disabled: { kind: 'unavailable' },
  kyc_check_not_found: { kind: 'not_found' },
  kyc_cursor_invalid: { kind: 'validation' },
  kyc_version_conflict: { kind: 'conflict' },
  kyc_identity_invalid: { kind: 'validation' },
  kyc_file_invalid: {
    kind: 'validation',
    issues: [{ field: 'fileId', code: 'invalid_format' }],
  },
  kyc_check_active: { kind: 'conflict' },
  kyc_provider_unavailable: { kind: 'unavailable' },
  kyc_provider_configuration: { kind: 'unavailable' },
  kyc_provider_response_invalid: { kind: 'unavailable' },
  kyc_submission_uncertain: { kind: 'unavailable' },
  kyc_processing_timeout: { kind: 'unavailable' },
  kyc_report_pending: { kind: 'conflict' },
} as const satisfies Record<string, ErrorDefinition>;
export type KycErrorCode = keyof typeof KYC_ERRORS;
export class KycError extends ApplicationError<KycErrorCode> {
  constructor(code: KycErrorCode, issues?: readonly FieldIssue[]) {
    super(code, KYC_ERRORS[code], issues);
  }
}
