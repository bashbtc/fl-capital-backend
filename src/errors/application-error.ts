import type { ValidationError } from 'class-validator';
export const FIELD_ISSUE_CODES = [
  'required',
  'invalid',
  'invalid_type',
  'invalid_email',
  'invalid_format',
  'invalid_option',
  'invalid_number',
  'invalid_date',
  'too_short',
  'too_long',
  'too_small',
  'too_large',
  'unexpected_field',
  'already_exists',
] as const;
export type FieldIssueCode = (typeof FIELD_ISSUE_CODES)[number];
export interface FieldIssue {
  readonly field: string;
  readonly code: FieldIssueCode;
}
export type ErrorKind =
  | 'validation'
  | 'conflict'
  | 'not_found'
  | 'forbidden'
  | 'unauthenticated'
  | 'unavailable'
  | 'unprocessable';
export interface ErrorDefinition {
  readonly kind: ErrorKind;
  readonly issues?: readonly FieldIssue[];
}

/** Expected application outcome. No transport, presentation text or unsafe cause. */
export class ApplicationError<Code extends string = string> extends Error {
  readonly kind: ErrorKind;
  readonly issues: readonly FieldIssue[];
  constructor(
    readonly code: Code,
    definition: ErrorDefinition,
    issues?: readonly FieldIssue[],
  ) {
    super(code);
    this.name = new.target.name;
    this.kind = definition.kind;
    this.issues = Object.freeze(
      (issues ?? definition.issues ?? []).map((issue) =>
        Object.freeze({ field: issue.field, code: issue.code }),
      ),
    );
  }
}

export class RequestValidationError extends ApplicationError<'validation_failed'> {
  constructor(issues: readonly FieldIssue[]) {
    super('validation_failed', { kind: 'validation' }, issues);
  }
}

/** Never serialize a caught error, its stack, query, parameters or nested cause. */
export function safeErrorDetails(error: unknown): { errorCode: string } {
  return {
    errorCode:
      error instanceof ApplicationError ? error.code : 'internal_error',
  };
}

const CONSTRAINT_ISSUES: Readonly<Record<string, FieldIssueCode>> = {
  isEmail: 'invalid_email',
  isPhoneNumber: 'invalid_format',
  matches: 'invalid_format',
  minLength: 'too_short',
  maxLength: 'too_long',
  isString: 'invalid_type',
  isIn: 'invalid_option',
  isInt: 'invalid_number',
  min: 'too_small',
  max: 'too_large',
  isIso8601: 'invalid_date',
  whitelistValidation: 'unexpected_field',
  nestedValidation: 'invalid_type',
};
export function requestValidationError(
  errors: ValidationError[],
): RequestValidationError {
  const issues: FieldIssue[] = [];
  const collect = (items: ValidationError[], parent = ''): void => {
    for (const item of items) {
      const path = parent ? `${parent}.${item.property}` : item.property;
      const constraint = Object.keys(item.constraints ?? {})[0];
      if (constraint) {
        const missing =
          item.value === undefined ||
          item.value === null ||
          (typeof item.value === 'string' && !item.value.trim());
        issues.push({
          field:
            constraint === 'whitelistValidation' ||
            !path ||
            path.length > 200 ||
            !/^[a-zA-Z][a-zA-Z0-9]*(?:\.[a-zA-Z0-9]+)*$/u.test(path)
              ? 'body'
              : path,
          code:
            missing && constraint !== 'whitelistValidation'
              ? 'required'
              : (CONSTRAINT_ISSUES[constraint] ?? 'invalid'),
        });
      }
      if (item.children?.length) collect(item.children, path);
    }
  };
  collect(errors);
  return new RequestValidationError(issues);
}
