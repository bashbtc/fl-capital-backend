import {
  parsePhoneNumberFromString,
  isSupportedCountry,
} from 'libphonenumber-js/max';
import { CustomerError } from './customers.errors.js';
import { createHash } from 'node:crypto';
import type { CreateCustomerDto } from './dto/customer-input.dto.js';
import type { CustomerType } from './customer.types.js';

export function assertCustomerShape(
  input: CreateCustomerDto,
  previous?: CustomerType,
): void {
  if (
    previous &&
    (previous === 'company') !== (input.customerType === 'company')
  )
    throw new CustomerError('customer_type_transition_invalid');
  if (input.inn.length !== (input.customerType === 'company' ? 10 : 12)) {
    throw new CustomerError('customer_inn_invalid');
  }
}

export function assertVersion(expected: number, actual: number): void {
  if (expected !== actual) throw new CustomerError('customer_version_conflict');
}

export function canonicalWallet(
  network: 'ERC20' | 'TRC20',
  address: string,
): string {
  if (network === 'ERC20' && /^0x[0-9a-fA-F]{40}$/u.test(address))
    return address.toLowerCase();
  if (network === 'TRC20' && /^T[1-9A-HJ-NP-Za-km-z]{33}$/u.test(address)) {
    const alphabet =
      '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
    let number = 0n;
    for (const letter of address)
      number = number * 58n + BigInt(alphabet.indexOf(letter));
    const bytes = Buffer.from(number.toString(16).padStart(50, '0'), 'hex');
    const hash = createHash('sha256')
      .update(createHash('sha256').update(bytes.subarray(0, 21)).digest())
      .digest();
    if (
      bytes.length === 25 &&
      bytes[0] === 0x41 &&
      hash.subarray(0, 4).equals(bytes.subarray(21))
    )
      return address;
  }
  throw new CustomerError('customer_wallet_address_invalid');
}

export function moscowToday(now = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Moscow',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const value = (kind: string) =>
    parts.find((part) => part.type === kind)!.value;
  return `${value('year')}-${value('month')}-${value('day')}`;
}

export function escapeHtml(value: string): string {
  return value.replace(
    /[&<>"']/gu,
    (character) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        character
      ]!,
  );
}

/** Accept national input only with an explicit phone-country context. */
export function normalizeCustomerPhone(
  value: unknown,
  country?: unknown,
): unknown {
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  const region =
    typeof country === 'string' && isSupportedCountry(country)
      ? country
      : undefined;
  if (
    !/^\+?[0-9 ()-]+$/u.test(trimmed) ||
    (!trimmed.startsWith('+') && !region)
  )
    return trimmed;
  const parsed = parsePhoneNumberFromString(trimmed, {
    defaultCountry: region,
    extract: false,
  });
  return parsed?.number ?? trimmed.replace(/[ ()-]/gu, '');
}

/** Validation uses the complete numbering plan, not just a global digit count. */
export function isValidCustomerPhone(
  value: unknown,
  country?: unknown,
): boolean {
  if (typeof value !== 'string' || !/^\+?[0-9 ()-]+$/u.test(value.trim()))
    return false;
  const region =
    typeof country === 'string' && isSupportedCountry(country)
      ? country
      : undefined;
  if (
    (country !== undefined && !region) ||
    (!value.trim().startsWith('+') && !region)
  )
    return false;
  const parsed = parsePhoneNumberFromString(value.trim(), {
    defaultCountry: region,
    extract: false,
  });
  return (
    !!parsed &&
    parsed.number.length <= 16 &&
    !parsed.ext &&
    parsed.isValid() &&
    (!region ||
      parsed.country === region ||
      (!parsed.country && parsed.getPossibleCountries().includes(region)))
  );
}

/** Versioned specimen rules; sources: docs/adr/0003-customer-country-and-document-formats.md. Passing never grants a positive review. */
export const CUSTOMER_DOCUMENT_FORMATS = [
  {
    code: 'ru-internal-v1',
    countryCode: 'RU',
    documentTypeCode: 'passport',
    name: 'Россия — внутренний паспорт',
    seriesPattern: '[0-9]{4}',
    numberPattern: '[0-9]{6}',
    seriesHint: 'Серия: 4 цифры.',
    numberHint: 'Номер: 6 цифр.',
    departmentCodeRequired: true,
    expiresAtRequired: false,
  },
  {
    code: 'kz-id-v1',
    countryCode: 'KZ',
    documentTypeCode: 'identity_card',
    name: 'Казахстан — удостоверение личности',
    seriesPattern: '',
    numberPattern: '[0-9]{9}',
    seriesHint: 'Серия не указывается.',
    numberHint: 'Номер документа: 9 цифр. Не ИИН.',
    departmentCodeRequired: false,
    expiresAtRequired: true,
  },
  {
    code: 'am-biometric-2012-v1',
    countryCode: 'AM',
    documentTypeCode: 'passport',
    name: 'Армения — биометрический паспорт, образец 2012 года',
    seriesPattern: 'B[A-Z]',
    numberPattern: '[0-9]{7}',
    seriesHint: 'Серия: 2 заглавные латинские буквы, первая B.',
    numberHint: 'Номер: 7 цифр.',
    departmentCodeRequired: false,
    expiresAtRequired: true,
  },
  {
    code: 'tj-id-2014-v1',
    countryCode: 'TJ',
    documentTypeCode: 'identity_card',
    name: 'Таджикистан — ID-карта, образец 2014 года',
    seriesPattern: '',
    numberPattern: 'A[0-9]{8}',
    seriesHint:
      'Внесите полный номер в поле «Номер документа», без отдельной серии.',
    numberHint: 'Латинская A и 8 цифр.',
    departmentCodeRequired: false,
    expiresAtRequired: true,
  },
] as const;

const DOCUMENT_COUNTRY_NAMES: Readonly<Record<string, readonly string[]>> = {
  RU: ['Россия', 'Российская Федерация'],
  KZ: ['Казахстан', 'Республика Казахстан'],
  AM: ['Армения', 'Республика Армения'],
  TJ: ['Таджикистан', 'Республика Таджикистан'],
};

export function assertIdentityFormat(
  input: {
    formatCode?: string;
    issuingCountry: string;
    series?: string;
    number: string;
    departmentCode?: string;
    expiresAt?: string;
  },
  documentTypeCode: string,
): void {
  // Historical and otherwise unsupported specimens retain the existing manual-review path.
  if (!input.formatCode) return;
  const format = CUSTOMER_DOCUMENT_FORMATS.find(
    (item) => item.code === input.formatCode,
  );
  if (!format)
    throw new CustomerError('customer_document_format_invalid', [
      { field: 'formatCode', code: 'invalid_option' },
    ]);
  const issues: import('../errors/application-error.js').FieldIssue[] = [];
  const countries = [
    format.countryCode,
    ...(DOCUMENT_COUNTRY_NAMES[format.countryCode] ?? []),
  ];
  if (
    !countries.some(
      (name) =>
        name.toLocaleLowerCase('ru') ===
        input.issuingCountry.toLocaleLowerCase('ru'),
    )
  )
    issues.push({ field: 'issuingCountry', code: 'invalid_option' });
  if (format.documentTypeCode !== documentTypeCode)
    issues.push({ field: 'documentTypeId', code: 'invalid_option' });
  for (const [field, pattern] of [
    ['series', format.seriesPattern],
    ['number', format.numberPattern],
  ] as const) {
    if (!new RegExp(`^(?:${pattern})$`, 'u').test(input[field] ?? ''))
      issues.push({ field, code: 'invalid_format' });
  }
  if (
    format.departmentCodeRequired &&
    !/^[0-9]{3}-[0-9]{3}$/u.test(input.departmentCode ?? '')
  )
    issues.push({ field: 'departmentCode', code: 'invalid_format' });
  if (format.expiresAtRequired && !input.expiresAt)
    issues.push({ field: 'expiresAt', code: 'required' });
  if (issues.length)
    throw new CustomerError('customer_document_format_invalid', issues);
}

export function assertIdentityDates(
  input: { birthDate: string; issuedAt: string; expiresAt?: string },
  today = moscowToday(),
): void {
  const issues: import('../errors/application-error.js').FieldIssue[] = [];
  if (input.birthDate >= today)
    issues.push({ field: 'birthDate', code: 'invalid_date' });
  if (input.issuedAt > today || input.issuedAt < input.birthDate)
    issues.push({ field: 'issuedAt', code: 'invalid_date' });
  if (input.expiresAt && input.expiresAt < input.issuedAt)
    issues.push({ field: 'expiresAt', code: 'invalid_date' });
  if (issues.length)
    throw new CustomerError('customer_document_dates_invalid', issues);
}
