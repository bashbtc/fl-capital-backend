import { AuditEventRegistry } from './audit-event.registry.js';
import { USER_AUDIT_DEFINITIONS } from '../users/audit/user-audit.definitions.js';
import type { AuditEventDefinition } from './audit.types.js';

const valid = {
  action: 'user.blocked',
  payloadVersion: 1,
  resourceId: '2',
  reason: 'Reviewed request',
  details: {},
};
describe('AuditEventRegistry', () => {
  const registry = new AuditEventRegistry(USER_AUDIT_DEFINITIONS);
  it.each([
    { ...valid, action: 'made.up' },
    { ...valid, payloadVersion: 2 },
    { ...valid, payloadVersion: '1' },
    { ...valid, actorUserId: 99 },
    { ...valid, reason: 'short' },
    { ...valid, reason: 'x'.repeat(501) },
    { ...valid, reason: undefined },
    { ...valid, reason: 9 },
    { ...valid, reason: 'reason\0invalid' },
    { ...valid, details: { password: 'must-not-persist' } },
    { ...valid, resourceId: '2147483648' },
    { ...valid, resourceId: '02' },
    { ...valid, resourceId: '-1' },
    { ...valid, details: { value: 'x'.repeat(8193) } },
    { ...valid, details: undefined },
    null,
    [],
  ])('rejects invalid event input without echoing its values', (input) => {
    expect(() => registry.validate(input, 'user')).toThrow();
  });
  it('limits the registered action to its allowed actor kinds', () => {
    expect(() => registry.validate(valid, 'system')).toThrow(
      'Unsupported audit event',
    );
  });
  it('normalizes required reasons without mutating caller data', () => {
    const input = { ...valid, reason: '  Reviewed request  ' };
    expect(registry.validate(input, 'user')).toMatchObject({
      reason: 'Reviewed request',
      resourceType: 'user',
    });
    expect(input.reason).toBe('  Reviewed request  ');
  });

  it('counts Unicode characters consistently with the database reason bound', () => {
    const reason = '🙂'.repeat(500);
    expect(registry.validate({ ...valid, reason }, 'user').reason).toBe(reason);
  });
  it.each(['🙂'.repeat(7), '🙂'.repeat(501)])(
    'rejects Unicode reasons outside the database character bounds',
    (reason) => {
      expect(() => registry.validate({ ...valid, reason }, 'user')).toThrow(
        'Invalid audit reason',
      );
    },
  );
  it('counts combining sequences as code points rather than grapheme clusters', () => {
    const reason = 'e\u0301'.repeat(4);
    expect(registry.validate({ ...valid, reason }, 'user').reason).toBe(reason);
  });
  it.each([
    { ...USER_AUDIT_DEFINITIONS[0]!, action: 'INVALID' },
    { ...USER_AUDIT_DEFINITIONS[0]!, action: 'x'.repeat(101) },
    { ...USER_AUDIT_DEFINITIONS[0]!, payloadVersion: 0 },
    { ...USER_AUDIT_DEFINITIONS[0]!, payloadVersion: 32768 },
    { ...USER_AUDIT_DEFINITIONS[0]!, actorKinds: [] },
    { ...USER_AUDIT_DEFINITIONS[0]!, actorKinds: ['invalid'] },
    { ...USER_AUDIT_DEFINITIONS[0]!, reason: 'invalid' },
    { ...USER_AUDIT_DEFINITIONS[0]!, parseDetails: null },
    { ...USER_AUDIT_DEFINITIONS[0]!, validateResourceId: null },
    { ...USER_AUDIT_DEFINITIONS[0]!, resourceType: '' },
  ])('fails startup for malformed definitions', (definition) => {
    expect(
      () => new AuditEventRegistry([definition as AuditEventDefinition]),
    ).toThrow();
  });
  it('fails startup for duplicate action/version definitions', () => {
    expect(
      () =>
        new AuditEventRegistry([
          ...USER_AUDIT_DEFINITIONS,
          USER_AUDIT_DEFINITIONS[0]!,
        ]),
    ).toThrow('Duplicate audit definition');
  });
  it('rejects circular input and treats redaction as a secondary safeguard', () => {
    const definition: AuditEventDefinition = {
      ...USER_AUDIT_DEFINITIONS[0]!,
      action: 'test.fact',
      actorKinds: ['system'],
      reason: 'optional',
      parseDetails: (input) => input as Record<string, unknown>,
    };
    const testRegistry = new AuditEventRegistry([definition]);
    const input = {
      action: 'test.fact',
      payloadVersion: 1,
      resourceId: '1',
      details: { nested: { secret: 'hidden' }, amount: '1.25' },
    };
    expect(testRegistry.validate(input, 'system').details).toEqual({
      nested: { secret: '[REDACTED]' },
      amount: '1.25',
    });
    const circular: Record<string, unknown> = {};
    circular.self = circular;
    expect(() =>
      testRegistry.validate({ ...input, details: circular }, 'system'),
    ).toThrow('Invalid audit details');
    expect(() =>
      testRegistry.validate({ ...input, details: { amount: 1.25 } }, 'system'),
    ).toThrow('Invalid audit JSON');
    expect(() =>
      registry.validate(
        {
          ...valid,
          action: 'user.created',
          reason: 'Reviewed request',
          details: { role: 'user' },
        },
        'user',
      ),
    ).toThrow('reason policy');
  });
});
