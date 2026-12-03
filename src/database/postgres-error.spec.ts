import { QueryFailedError } from 'typeorm';
import {
  isDatabaseUnavailable,
  persistWithConstraints,
  postgresFailure,
} from './postgres-error.js';
import { UserError } from '../users/users.errors.js';

describe('PostgreSQL error boundary', () => {
  const conflicts = { user_email: () => new UserError('user_email_reserved') };
  it('recognizes driver and TypeORM errors without copying SQL or parameters', () => {
    const driver = Object.assign(new Error('secret'), {
      code: '23505',
      constraint: 'user_email',
      detail: 'private',
    });
    expect(postgresFailure(driver)).toEqual({
      code: '23505',
      constraint: 'user_email',
    });
    expect(
      postgresFailure(new QueryFailedError('SQL', ['secret'], driver)),
    ).toEqual({ code: '23505', constraint: 'user_email' });
    for (const value of [undefined, null, 'failure', {}, { code: 123 }])
      expect(postgresFailure(value)).toBeUndefined();
  });
  it('maps only a known unique constraint on the operation that owns it', async () => {
    await expect(
      persistWithConstraints(async () => {
        throw { code: '23505', constraint: 'user_email' };
      }, conflicts),
    ).rejects.toMatchObject({
      code: 'user_email_reserved',
      issues: [{ field: 'email', code: 'already_exists' }],
    });
    await expect(
      persistWithConstraints(async () => 'saved', conflicts),
    ).resolves.toBe('saved');
  });
  it.each([
    { code: '23505', constraint: 'audit_event_unique' },
    { code: '23505' },
    { code: '23505', constraint: 'toString' },
    { code: '23503', constraint: 'user_email' },
    { code: '23514', constraint: 'user_email' },
    new Error('unexpected'),
  ])(
    'preserves unrelated failures for safe boundary handling: %o',
    async (failure) => {
      await expect(
        persistWithConstraints(async () => {
          throw failure;
        }, conflicts),
      ).rejects.toBe(failure);
    },
  );
  it.each([
    '08006',
    '53300',
    '57P01',
    '57P02',
    '57P03',
    'ECONNREFUSED',
    'ECONNRESET',
    'ETIMEDOUT',
    'EPIPE',
  ])('recognizes an availability failure %s', (code) => {
    expect(isDatabaseUnavailable({ code })).toBe(true);
  });
  it('does not classify ordinary defects as outages', () => {
    expect(isDatabaseUnavailable({ code: '23505' })).toBe(false);
    expect(isDatabaseUnavailable(new Error('unavailable'))).toBe(false);
  });
});
