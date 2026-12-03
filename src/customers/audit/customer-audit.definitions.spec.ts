import {
  CustomerAuditDetails,
  customerAuditChanges,
  CUSTOMER_AUDIT_DEFINITIONS,
} from './customer-audit.definitions.js';
import { AuditEventRegistry } from '../../audit/audit-event.registry.js';
describe('customer audit definitions', () => {
  const registry = new AuditEventRegistry(CUSTOMER_AUDIT_DEFINITIONS);
  const event = (
    action: string,
    details: CustomerAuditDetails | Record<string, unknown>,
  ) => ({ action, payloadVersion: 1, resourceId: '12', details });
  it('allows only versioned safe fields and no personal data', () => {
    expect(
      registry.validate(
        event('customer.updated', { changedFields: ['email', 'middleName'] }),
        'user',
      ).resourceType,
    ).toBe('customer');
    expect(() =>
      registry.validate(
        event('customer.updated', { changedFields: ['passportNumber'] }),
        'user',
      ),
    ).toThrow();
    expect(() =>
      registry.validate(
        event('customer.updated', { changedFields: ['email', 'email'] }),
        'user',
      ),
    ).toThrow();
    expect(() =>
      registry.validate(
        event('customer.note_added', { noteId: 1, text: 'Private' }),
        'user',
      ),
    ).toThrow();
    expect(() =>
      registry.validate(event('customer.note_added', {}), 'user'),
    ).toThrow();
  });
  it('requires trusted-looking typed resource references and review states', () => {
    expect(() =>
      registry.validate(
        event('customer.representative_added', { personId: -1 }),
        'user',
      ),
    ).toThrow();
    expect(() =>
      registry.validate(
        event('customer.document_uploaded', { fileId: 'private-path' }),
        'user',
      ),
    ).toThrow();
    expect(() =>
      registry.validate(
        event('customer.review_recorded', {
          reviewId: 1,
          kind: 'random',
          state: 'passed',
        }),
        'user',
      ),
    ).toThrow();
    expect(() =>
      registry.validate(
        event('customer.review_recorded', {
          reviewId: 1,
          kind: 'kyc',
          state: 'random',
        }),
        'user',
      ),
    ).toThrow();
  });
  it('rejects fields and states belonging to a different action', () => {
    for (const [action, details] of [
      [
        'customer.bank_account_updated',
        { bankAccountId: 1, changedFields: ['middleName'] },
      ],
      ['customer.questionnaire_updated', { changedFields: ['email'] }],
      [
        'customer.representative_updated',
        { personId: 1, changedFields: ['companyName'] },
      ],
      [
        'customer.document_checked',
        { fileId: '019b022a-2d81-7000-8000-000000000001', state: 'passed' },
      ],
    ] as const)
      expect(() => registry.validate(event(action, details), 'user')).toThrow();
  });
  it('permits the reconciliation system only for file-check facts', () => {
    const fileId = '019b022a-2d81-7000-8000-000000000001';
    expect(
      registry.validate(
        event('customer.document_checked', { fileId, state: 'available' }),
        'system',
      ).action,
    ).toBe('customer.document_checked');
    expect(() =>
      registry.validate(
        event('customer.document_uploaded', { fileId }),
        'system',
      ),
    ).toThrow();
  });
  it('records durable file availability without claiming an antivirus verdict', () => {
    const fileId = '019b022a-2d81-7000-8000-000000000001';
    expect(
      registry.validate(event('customer.document_stored', { fileId }), 'system')
        .action,
    ).toBe('customer.document_stored');
    expect(() =>
      registry.validate(
        event('customer.document_stored', { fileId, state: 'available' }),
        'user',
      ),
    ).toThrow();
  });
  it('records v2 non-personal changes and refuses plaintext personal fields or inconsistent diffs', () => {
    const changes = customerAuditChanges(
      { companyName: 'ООО До', email: 'old@example.com' },
      { companyName: 'ООО После', email: 'new@example.com' },
    );
    expect(changes).toEqual([
      { field: 'companyName', from: 'ООО До', to: 'ООО После' },
    ]);
    const valid = {
      action: 'customer.updated',
      payloadVersion: 2,
      resourceId: '12',
      details: { changedFields: ['companyName', 'email'], changes },
    };
    expect(registry.validate(valid, 'user').details).toEqual(valid.details);
    for (const changes of [
      [{ field: 'email', from: 'old@example.com', to: 'new@example.com' }],
      [{ field: 'companyName', from: 'same', to: 'same' }],
      [{ field: 'companyName', from: null, to: 'x'.repeat(501) }],
      [{ field: 'companyName', from: null, to: 'new', extra: 'private' }],
      [{ field: 'usesNpd', from: false, to: 'yes' }],
      [{ field: 'customerType', from: 'individual', to: 'random' }],
      [valid.details.changes[0], valid.details.changes[0]],
    ])
      expect(() =>
        registry.validate(
          { ...valid, details: { ...valid.details, changes } },
          'user',
        ),
      ).toThrow();
    expect(() =>
      registry.validate(
        { ...valid, details: { ...valid.details, changedFields: ['email'] } },
        'user',
      ),
    ).toThrow();
    expect(() =>
      registry.validate(
        { ...valid, details: { changedFields: ['email'] } },
        'user',
      ),
    ).toThrow();
  });
});
