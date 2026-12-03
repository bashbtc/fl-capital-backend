import { AuditEventRegistry } from '../audit/audit-event.registry.js';
import { IMPERSONATION_AUDIT_DEFINITIONS } from './impersonation-audit.definitions.js';

describe('impersonation audit definitions', () => {
  const registry = new AuditEventRegistry(IMPERSONATION_AUDIT_DEFINITIONS);
  const base = { payloadVersion: 1, resourceId: '2' };
  it.each(['manual', 'sign_out'] as const)(
    'preserves the allowlisted %s exit cause',
    (endReason) => {
      expect(
        registry.validate(
          {
            ...base,
            action: 'impersonation.ended',
            details: { initiatingAdministratorId: 1, endReason },
          },
          'user',
        ).details,
      ).toEqual({ initiatingAdministratorId: 1, endReason });
    },
  );
  it.each(['impersonation.expired', 'impersonation.revoked'] as const)(
    'restricts %s to system attribution',
    (action) => {
      const event = {
        ...base,
        action,
        details: { initiatingAdministratorId: 1 },
      };
      expect(registry.validate(event, 'system').action).toBe(action);
      expect(() => registry.validate(event, 'user')).toThrow('Unsupported');
    },
  );
  it.each([
    {
      action: 'impersonation.started',
      details: { initiatingAdministratorId: 0 },
    },
    {
      action: 'impersonation.started',
      details: { initiatingAdministratorId: 1, password: 'hidden' },
    },
    {
      action: 'impersonation.ended',
      details: { initiatingAdministratorId: 1 },
    },
    {
      action: 'impersonation.ended',
      details: { initiatingAdministratorId: 1, endReason: 'anything' },
    },
    { action: 'session.listed', details: { sessionToken: 'hidden' } },
  ])('rejects missing, invalid or unapproved payload fields', (input) => {
    expect(() => registry.validate({ ...base, ...input }, 'user')).toThrow();
  });
  it('does not collect a free-text reason or credentials on entry', () => {
    expect(() =>
      registry.validate(
        {
          ...base,
          action: 'impersonation.started',
          reason: 'unrequested reason',
          details: { initiatingAdministratorId: 1 },
        },
        'user',
      ),
    ).toThrow('reason policy');
    expect(
      registry.validate(
        { ...base, action: 'session.listed', details: {} },
        'user',
      ).details,
    ).toEqual({});
  });
});
