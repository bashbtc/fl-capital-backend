import { randomUUID } from 'node:crypto';
import {
  decodeKycCursor,
  kycCursor,
  parseBeorgReport,
  prepareKycSnapshot,
} from './kyc-rules.js';
import type { KycSnapshot } from './kyc.types.js';

describe('KYC rules', () => {
  const person = {
    firstName: 'Иван',
    middleName: 'Иванович',
    lastName: 'Тестовый',
  };
  const identity = {
    issuingCountry: 'Россия',
    birthDate: '1990-01-02',
    number: '4500123456',
  };
  const snapshot: KycSnapshot = {
    documentType: 'PASSPORT',
    fields: {
      firstName: 'Иван',
      birthDate: '1990-01-02',
      series: '4500',
      number: '123456',
    },
  };
  const response = (
    metadata: Record<string, unknown> = {},
    data: Record<string, unknown> = {},
  ) => ({
    document_id: 's-test',
    documents: [
      { key: 'IDENTITY', type: 'PASSPORT', broken: true, data, metadata },
    ],
  });
  it('splits a combined Russian passport number and preserves the entered snapshot', () => {
    expect(
      prepareKycSnapshot(person, identity, 'passport', '123456789012'),
    ).toEqual({
      documentType: 'PASSPORT',
      fields: {
        ...person,
        birthDate: '1990-01-02',
        series: '4500',
        number: '123456',
        inn: '123456789012',
      },
    });
  });
  it('uses foreign passport processing without imposing Russian series rules', () => {
    expect(
      prepareKycSnapshot(
        person,
        { ...identity, issuingCountry: 'BY', number: 'AB1234567' },
        'passport',
        null,
      ).documentType,
    ).toBe('PASSPORT_FRGN');
  });
  it.each([
    ['identity_card', identity],
    ['passport', {}],
    ['passport', { ...identity, number: '123' }],
  ])('rejects unsupported or incomplete identities', (type, details) => {
    expect(() => prepareKycSnapshot(person, details, type, null)).toThrow(
      expect.objectContaining({ code: 'kyc_identity_invalid' }),
    );
  });
  it('reads the live response metadata and does not blame document fields for unavailable Gosuslugi', () => {
    const report = parseBeorgReport(
      response({
        verifications: { status: 0, bad_fields: [] },
        check_result: { details: { logic: { status: 'Approved' } } },
        fraud_check: { fraud: 0, error_code: 0, comment: 'Good' },
        external_integrations: {
          gosuslugi: { status: 3 },
          terrorist_extremist: { value: false },
          eu_sanctions: { status_code: 0, value: true },
          inn: { status: true, value: '123456789012' },
        },
      }),
      snapshot,
      's-test',
    );
    expect(report.checks).toEqual(
      expect.arrayContaining([
        { code: 'document_processing', status: 'passed' },
        { code: 'fraud_check', status: 'passed' },
        { code: 'gosuslugi', status: 'unavailable' },
        { code: 'terrorist_extremist', status: 'passed' },
        { code: 'eu_sanctions', status: 'passed' },
        { code: 'inn', status: 'passed' },
      ]),
    );
    expect(report.fields.inn).toBe('123456789012');
    expect(report.fraudDescription).toBe('Good');
  });
  it('normalizes recognition for comparisons but never fills missing OCR fields with entered data', () => {
    const report = parseBeorgReport(
      response(
        {},
        {
          FirstName: ' иВан ',
          BirthDate: '02.01.1990',
          Series: '4501',
          Number: 123456,
        },
      ),
      snapshot,
      's-test',
    );
    expect(report.comparisons).toEqual([
      { field: 'firstName', status: 'matches' },
      { field: 'birthDate', status: 'matches' },
      { field: 'series', status: 'differs' },
      { field: 'number', status: 'missing' },
    ]);
    expect(report.fields).not.toHaveProperty('number');
  });
  it('keeps unperformed checks separate from positive results', () => {
    expect(
      parseBeorgReport(response(), snapshot, 's-test').checks.every(
        (c) => c.status === 'not_performed',
      ),
    ).toBe(true);
  });
  it('recognizes provider attention results and opposite boolean polarity of list checks', () => {
    const report = parseBeorgReport(
      response({
        verifications: { status: 1 },
        fraud_check: { fraud: 1, error_code: 1 },
        external_integrations: {
          gosuslugi: { status: 0 },
          terrorist_extremist: { value: true },
          ofac: { status_code: 1, value: false },
          foreign_agent: { status_code: 3 },
        },
      }),
      snapshot,
      's-test',
    );
    expect(report.checks).toEqual(
      expect.arrayContaining([
        { code: 'document_processing', status: 'attention' },
        { code: 'fraud_check', status: 'attention' },
        { code: 'gosuslugi', status: 'attention' },
        { code: 'terrorist_extremist', status: 'attention' },
        { code: 'ofac', status: 'attention' },
        { code: 'foreign_agent', status: 'unavailable' },
      ]),
    );
  });
  it('preserves unknown fraud outcomes for manual review', () => {
    const report = parseBeorgReport(
      response({
        fraud_check: { fraud: 0, error_code: 99 },
        check_result: { details: { logic: { status: 'Attention' } } },
      }),
      snapshot,
      's-test',
    );
    expect(report.checks).toEqual(
      expect.arrayContaining([
        { code: 'fraud_check', status: 'manual_review' },
        { code: 'document_processing', status: 'manual_review' },
      ]),
    );
  });
  it('marks Russian-only checks inapplicable for a foreign passport', () => {
    const raw = response();
    raw.documents[0]!.type = 'PASSPORT_FRGN';
    const result = parseBeorgReport(
      raw,
      { documentType: 'PASSPORT_FRGN', fields: {} },
      's-test',
    );
    expect(result.checks).toEqual(
      expect.arrayContaining([
        { code: 'gosuslugi', status: 'not_applicable' },
        { code: 'inn', status: 'not_applicable' },
      ]),
    );
  });
  it.each([
    null,
    {},
    { document_id: 'other', documents: [] },
    { document_id: 's-test', documents: [{ key: 'wrong', type: 'PASSPORT' }] },
    {
      document_id: 's-test',
      documents: [{ key: 'IDENTITY', type: 'ID_CARD' }],
    },
  ])('rejects unbound or unsupported provider responses', (raw) => {
    expect(() => parseBeorgReport(raw, snapshot, 's-test')).toThrow(
      expect.objectContaining({ code: 'kyc_provider_response_invalid' }),
    );
  });
  it('round-trips cursors for attempts and responses', () => {
    const id = randomUUID(),
      createdAt = new Date('2026-12-01T10:00:00.000Z');
    for (const row of [
      { createdAt, customerKycCheckId: id },
      {
        createdAt,
        customerKycExchangeId: id,
        customerKycCheckId: randomUUID(),
      },
    ])
      expect(decodeKycCursor(kycCursor(row))).toEqual({
        at: createdAt.toISOString(),
        id,
      });
    expect(decodeKycCursor(undefined)).toBeUndefined();
  });
  it.each([
    'bad',
    'x'.repeat(301),
    Buffer.from(JSON.stringify({ at: 'bad', id: randomUUID() })).toString(
      'base64url',
    ),
  ])('rejects malformed cursors', (value) => {
    expect(() => decodeKycCursor(value)).toThrow(
      expect.objectContaining({ code: 'kyc_cursor_invalid' }),
    );
  });
});
