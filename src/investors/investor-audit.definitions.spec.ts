import { randomUUID } from 'node:crypto';
import { AuditEventRegistry } from '../audit/audit-event.registry.js';
import {
  INVESTOR_ACTIONS,
  INVESTOR_AUDIT_DEFINITIONS,
} from './investor-audit.definitions.js';
describe('investor audit definitions', () => {
  const registry = new AuditEventRegistry(INVESTOR_AUDIT_DEFINITIONS);
  const details = () => ({
    attemptId: randomUUID(),
    documentId: null,
    fileId: null,
    from: false,
    to: true,
    qualifiedOn: '2026-12-03',
    previousQualifiedOn: null,
  });
  it.each(INVESTOR_ACTIONS)(
    'accepts the safe versioned shape for %s',
    (action) => {
      expect(
        registry.validate(
          { action, payloadVersion: 1, resourceId: '12', details: details() },
          'user',
        ),
      ).toMatchObject({ action, resourceType: 'customer' });
    },
  );
  it('accepts safe document references but rejects PII and malformed fields', () => {
    const event = {
      action: INVESTOR_ACTIONS[0],
      payloadVersion: 1,
      resourceId: '12',
      details: { ...details(), documentId: randomUUID(), fileId: randomUUID() },
    };
    expect(() => registry.validate(event, 'user')).not.toThrow();
    for (const invalid of [
      { passport: '4500 123456' },
      { from: 'qualified' },
      { qualifiedOn: 'tomorrow' },
      { attemptId: 'wrong' },
    ])
      expect(() =>
        registry.validate(
          { ...event, details: { ...event.details, ...invalid } },
          'user',
        ),
      ).toThrow();
    expect(() => registry.validate(event, 'service')).toThrow();
  });
});
