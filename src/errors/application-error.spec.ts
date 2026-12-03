import {
  ApplicationError,
  RequestValidationError,
  requestValidationError,
  safeErrorDetails,
} from './application-error.js';
import { CustomerError } from '../customers/customers.errors.js';

describe('ApplicationError', () => {
  it('carries typed meaning and immutable issues without transport or UI text', () => {
    const error = new CustomerError('customer_email_exists');
    expect(error).toBeInstanceOf(ApplicationError);
    expect(error).toMatchObject({
      code: 'customer_email_exists',
      kind: 'conflict',
      issues: [{ field: 'email', code: 'already_exists' }],
    });
    expect(error.message).toBe('customer_email_exists');
    expect(error).not.toHaveProperty('status');
    expect(Object.isFrozen(error.issues)).toBe(true);
    expect(Object.isFrozen(error.issues[0])).toBe(true);
  });
  it('copies supplied issues and safely presents unknown CLI/worker errors', () => {
    const input = [{ field: 'email', code: 'invalid_email' as const }];
    const error = new RequestValidationError(input);
    input[0]!.field = 'changed';
    expect(error.issues[0]!.field).toBe('email');
    expect(safeErrorDetails(error)).toEqual({ errorCode: 'validation_failed' });
    expect(
      safeErrorDetails(
        Object.assign(new Error('private SQL'), { parameters: ['secret'] }),
      ),
    ).toEqual({ errorCode: 'internal_error' });
  });
  it('maps nested validation to field paths and excludes targets, values and regexp text', () => {
    const error = requestValidationError([
      {
        property: 'email',
        value: 'private@email.example',
        target: { password: 'secret' },
        constraints: { isEmail: 'email must match secret regexp' },
      },
      {
        property: 'representative',
        children: [
          {
            property: 'firstName',
            value: '   ',
            constraints: { minLength: 'raw text' },
          },
        ],
      },
      {
        property: 'private-field-name',
        constraints: { whitelistValidation: 'raw text' },
      },
      { property: 'extra', value: 1, constraints: { unknown: 'raw text' } },
    ]);
    expect(error.issues).toEqual([
      { field: 'email', code: 'invalid_email' },
      { field: 'representative.firstName', code: 'required' },
      { field: 'body', code: 'unexpected_field' },
      { field: 'extra', code: 'invalid' },
    ]);
    expect(JSON.stringify(error)).not.toMatch(
      /private|secret|regexp|target|raw text/u,
    );
  });
});
