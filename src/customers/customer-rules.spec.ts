import {
  assertIdentityDates,
  assertIdentityFormat,
  normalizeCustomerPhone,
  isValidCustomerPhone,
  assertCustomerShape,
  assertVersion,
  canonicalWallet,
  moscowToday,
  escapeHtml,
} from './customer-rules.js';
import { CreateCustomerDto } from './dto/customer-input.dto.js';

describe('customer rules', () => {
  it('keeps personal type transitions separate from companies', () => {
    expect(() =>
      assertCustomerShape(
        {
          customerType: 'entrepreneur',
          inn: '123456789012',
        } as CreateCustomerDto,
        'individual',
      ),
    ).not.toThrow();
    expect(() =>
      assertCustomerShape(
        { customerType: 'company', inn: '1234567890' } as CreateCustomerDto,
        'individual',
      ),
    ).toThrow('customer_type_transition_invalid');
    expect(() =>
      assertCustomerShape({
        customerType: 'individual',
        inn: '1234567890',
      } as CreateCustomerDto),
    ).toThrow('customer_inn_invalid');
  });
  it('rejects lost updates', () => {
    expect(() => assertVersion(2, 2)).not.toThrow();
    expect(() => assertVersion(1, 2)).toThrow('customer_version_conflict');
  });
  it('normalizes EVM addresses but validates TRON checksum without lowercasing', () => {
    expect(
      canonicalWallet('ERC20', '0xAb00000000000000000000000000000000000001'),
    ).toBe('0xab00000000000000000000000000000000000001');
    const tron = 'TQmYQ2iCq9XxEJ2dW98P4AWN4Yg1n5W2pR';
    // A syntactically plausible mock address is not necessarily checksum-valid.
    expect(() => canonicalWallet('TRC20', tron)).toThrow();
    const real = 'TLa2f6VPqDgRE67v1736s7bJ8Ray5wYjU7';
    expect(canonicalWallet('TRC20', real)).toBe(real);
    expect(() => canonicalWallet('TRC20', real.toLowerCase())).toThrow();
    expect(() => canonicalWallet('ERC20', '0x123')).toThrow();
  });
  it('uses Moscow dates at the UTC day boundary and escapes printable personal data', () => {
    expect(moscowToday(new Date('2026-11-21T21:00:00Z'))).toBe('2026-11-22');
    expect(moscowToday(new Date('2026-11-21T20:59:59Z'))).toBe('2026-11-21');
    expect(escapeHtml('<script>"x" & \'y\'</script>')).toBe(
      '&lt;script&gt;&quot;x&quot; &amp; &#39;y&#39;&lt;/script&gt;',
    );
  });
});

describe('customer phone normalization', () => {
  it.each([
    [' +7 (999) 123-45-67 ', '+79991234567'],
    ['+375 (29) 123-45-67', '+375291234567'],
    ['+998 90 123 45 67', '+998901234567'],
    ['8 (999) 123-45-67', '8 (999) 123-45-67'],
  ])('normalizes only explicit international numbers: %s', (raw, expected) =>
    expect(normalizeCustomerPhone(raw)).toBe(expected),
  );
  it('does not hide letters or extensions from DTO validation', () => {
    expect(normalizeCustomerPhone('+7 999 123 45 67 ext 2')).toBe(
      '+7 999 123 45 67 ext 2',
    );
    expect(normalizeCustomerPhone(null)).toBeNull();
  });
});
describe('specimen-specific identity formats', () => {
  it.each([
    ['ru-internal-v1', 'Россия', 'passport', '4512', '123456', '770-001'],
    ['kz-id-v1', 'Казахстан', 'identity_card', '', '012345678', ''],
    ['am-biometric-2012-v1', 'Армения', 'passport', 'BA', '0012345', ''],
    ['tj-id-2014-v1', 'Таджикистан', 'identity_card', '', 'A01234567', ''],
  ])(
    'accepts the documented %s variant without changing leading zeroes',
    (formatCode, issuingCountry, type, series, number, departmentCode) => {
      expect(() =>
        assertIdentityFormat(
          {
            formatCode,
            issuingCountry,
            series,
            number,
            departmentCode,
            expiresAt: '2099-01-01',
          },
          type,
        ),
      ).not.toThrow();
    },
  );
  it('rejects mismatched country and document type with safe field issues', () => {
    expect(() =>
      assertIdentityFormat(
        {
          formatCode: 'kz-id-v1',
          issuingCountry: 'Россия',
          number: '012345678',
          expiresAt: '2099-01-01',
        },
        'passport',
      ),
    ).toThrow(
      expect.objectContaining({
        issues: [
          { field: 'issuingCountry', code: 'invalid_option' },
          { field: 'documentTypeId', code: 'invalid_option' },
        ],
      }),
    );
  });
  it('does not accept a national identifier, Cyrillic lookalike, missing expiry or fabricated profile', () => {
    expect(() =>
      assertIdentityFormat(
        {
          formatCode: 'kz-id-v1',
          issuingCountry: 'Казахстан',
          number: '123456789012',
        },
        'identity_card',
      ),
    ).toThrow(
      expect.objectContaining({
        issues: [
          { field: 'number', code: 'invalid_format' },
          { field: 'expiresAt', code: 'required' },
        ],
      }),
    );
    expect(() =>
      assertIdentityFormat(
        {
          formatCode: 'tj-id-2014-v1',
          issuingCountry: 'Таджикистан',
          number: 'А01234567',
          expiresAt: '2099-01-01',
        },
        'identity_card',
      ),
    ).toThrow('customer_document_format_invalid');
    expect(() =>
      assertIdentityFormat(
        { formatCode: 'invented-v1', issuingCountry: 'Россия', number: '1' },
        'passport',
      ),
    ).toThrow('customer_document_format_invalid');
  });
  it('keeps older and unsupported foreign specimens on the existing manual-review path', () => {
    expect(() =>
      assertIdentityFormat(
        { issuingCountry: 'Кыргызстан', series: 'AN', number: '0123456' },
        'passport',
      ),
    ).not.toThrow();
    expect(() =>
      assertIdentityFormat(
        { issuingCountry: 'Узбекистан', series: 'AA', number: '0123456' },
        'passport',
      ),
    ).not.toThrow();
  });
});

describe('identity calendar relationships', () => {
  it('keeps chronological errors attached to safe field names', () => {
    expect(() =>
      assertIdentityDates(
        {
          birthDate: '2030-01-01',
          issuedAt: '2029-01-01',
          expiresAt: '2020-01-01',
        },
        '2026-11-25',
      ),
    ).toThrow(
      expect.objectContaining({
        issues: [
          { field: 'birthDate', code: 'invalid_date' },
          { field: 'issuedAt', code: 'invalid_date' },
          { field: 'expiresAt', code: 'invalid_date' },
        ],
      }),
    );
  });
  it('accepts an earlier leap-day birthday and issuance today', () => {
    expect(() =>
      assertIdentityDates(
        { birthDate: '1992-02-29', issuedAt: '2026-11-25' },
        '2026-11-25',
      ),
    ).not.toThrow();
  });
});

describe('national numbering plans', () => {
  it.each([
    ['RU', '+79991234567', true],
    ['KZ', '+77711234567', true],
    ['KZ', '+77172123456', true],
    ['KZ', '+79991234567', false],
    ['RU', '+77711234567', false],
    ['BY', '+375291234567', true],
    ['BY', '+37529123456', false],
    ['GB', '+442079460018', true],
    ['GB', '+4420794600189', false],
    ['RU', '+711111111111111', false],
    ['RU', '+71111111111', false],
    [undefined, '+80012345678', true],
    ['AQ', '+79991234567', false],
  ])(
    'checks %s number %s against its range, length and type metadata',
    (country, phone, expected) =>
      expect(isValidCustomerPhone(phone, country)).toBe(expected),
  );
  it('rejects local input without context and preserves it until explicit editing', () => {
    expect(isValidCustomerPhone('8 (999) 123-45-67')).toBe(false);
    expect(normalizeCustomerPhone('8 (999) 123-45-67')).toBe(
      '8 (999) 123-45-67',
    );
    expect(normalizeCustomerPhone('8 (999) 123-45-67', 'RU')).toBe(
      '+79991234567',
    );
    expect(isValidCustomerPhone(null)).toBe(false);
  });
});
