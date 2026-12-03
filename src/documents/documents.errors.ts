import {
  ApplicationError,
  type ErrorDefinition,
  type FieldIssue,
} from '../errors/application-error.js';

export const DOCUMENTS_ERRORS = {
  document_ownership_context_invalid: { kind: 'unprocessable' },
  consent_already_attached: { kind: 'conflict' },
  consent_attachment_invalid: { kind: 'validation' },
  consent_data_incomplete: { kind: 'unprocessable' },
  consent_not_found: { kind: 'not_found' },
  document_authority_context_invalid: { kind: 'validation' },
  document_charter_context_invalid: { kind: 'validation' },
  document_format_invalid: { kind: 'validation' },
  document_not_available: { kind: 'conflict' },
  document_not_found: { kind: 'not_found' },
  document_pii_forbidden: { kind: 'forbidden' },
  document_required: { kind: 'validation' },
  document_size_invalid: { kind: 'validation' },
  document_storage_unavailable: { kind: 'unavailable' },
} as const satisfies Record<string, ErrorDefinition>;

export type DocumentErrorCode = keyof typeof DOCUMENTS_ERRORS;
export class DocumentError extends ApplicationError<DocumentErrorCode> {
  constructor(code: DocumentErrorCode, issues?: readonly FieldIssue[]) {
    super(code, DOCUMENTS_ERRORS[code], issues);
  }
}
