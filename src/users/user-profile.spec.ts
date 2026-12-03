import {
  normalizeUserName,
  normalizeUserProfile,
  parseVerifiedUserNames,
} from './user-profile.js';

describe('user profile normalization', () => {
  it('normalizes Unicode and collapses surrounding and repeated whitespace', () => {
    expect(normalizeUserName('  Анна\t Сергеевна  ')).toBe('Анна Сергеевна');
    expect(normalizeUserName('Ａｎｎａ')).toBe('Anna');
  });

  it('normalizes every required name independently', () => {
    expect(
      normalizeUserProfile({
        firstName: '  Анна ',
        middleName: ' Сергеевна ',
        lastName: ' Миронова  ',
      }),
    ).toEqual({
      firstName: 'Анна',
      middleName: 'Сергеевна',
      lastName: 'Миронова',
    });
  });
});

const row = {
  userId: 1,
  expectedUpdatedAt: '2026-01-01T00:00:00Z',
  firstName: ' Анна ',
  middleName: ' Сергеевна ',
  lastName: ' Миронова ',
};
describe('verified user names', () => {
  it('normalizes verified data without changing identity or version', () => {
    expect(parseVerifiedUserNames([row])).toEqual([
      {
        ...row,
        firstName: 'Анна',
        middleName: 'Сергеевна',
        lastName: 'Миронова',
      },
    ]);
  });
  it.each([
    null,
    [],
    [null],
    [row, row],
    [{ ...row, userId: -1 }],
    [{ ...row, userId: 2 ** 40 }],
    [{ ...row, expectedUpdatedAt: 'invalid' }],
    [{ ...row, middleName: '' }],
    [{ ...row, firstName: 9 }],
    [{ ...row, lastName: 'x'.repeat(81) }],
    Array.from({ length: 1001 }, (_, i) => ({ ...row, userId: i + 1 })),
  ])(
    'rejects malformed, duplicate, or oversized input without echoing data',
    (input) => {
      expect(() => parseVerifiedUserNames(input)).toThrow('Expected 1–1000');
    },
  );
});
