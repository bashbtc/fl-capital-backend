import { AuditEventRegistry } from '../../audit/audit-event.registry.js';
import { USER_AUDIT_DEFINITIONS } from './user-audit.definitions.js';
describe('user audit definitions', () => {
  const registry = new AuditEventRegistry(USER_AUDIT_DEFINITIONS);
  it('permits trusted service password recovery without opening other user actions to services', () => {
    expect(
      registry.validate(
        {
          action: 'user.password_reset',
          payloadVersion: 1,
          resourceId: '2',
          reason: 'Reissue unused administrator bootstrap password',
          details: {},
        },
        'service',
      ),
    ).toMatchObject({ action: 'user.password_reset', resourceId: '2' });
    for (const definition of USER_AUDIT_DEFINITIONS) {
      if (definition.action === 'user.password_reset') continue;
      expect(() =>
        registry.validate(
          {
            action: definition.action,
            payloadVersion: 1,
            resourceId: '2',
            details: {},
          },
          'service',
        ),
      ).toThrow('Unsupported audit event');
    }
  });
  it.each([
    ['user.created', { role: 'user' }, undefined],
    ['user.profile_updated', { changedFields: ['email'] }, undefined],
    [
      'user.role_changed',
      {
        previousRole: 'user',
        newRole: 'administrator',
        changedFields: ['role'],
      },
      undefined,
    ],
    ['user.blocked', {}, 'Reviewed request'],
    ['user.unblocked', {}, 'Reviewed request'],
    ['user.password_reset', {}, undefined],
    ['user.mfa_reset', {}, 'Reviewed request'],
    [
      'user.session_revoked',
      { sessionUuid: '8a56ff84-62c8-4075-bad7-201b022a6991' },
      undefined,
    ],
  ])(
    'accepts the documented version-1 shape for %s',
    (action, details, reason) => {
      expect(
        registry.validate(
          { action, details, reason, payloadVersion: 1, resourceId: '2' },
          'user',
        ),
      ).toMatchObject({ action, details, resourceType: 'user' });
    },
  );
  it.each([
    ['user.created', { role: 'unknown' }],
    ['user.created', { role: 'user', password: 'hidden' }],
    ['user.profile_updated', { changedFields: ['role'] }],
    ['user.profile_updated', { changedFields: ['email', 'email'] }],
    ['user.profile_updated', { changedFields: [4] }],
    ['user.profile_updated', {}],
    [
      'user.role_changed',
      { previousRole: 'user', newRole: 'user', changedFields: ['role'] },
    ],
    [
      'user.role_changed',
      {
        previousRole: 'user',
        newRole: 'administrator',
        changedFields: ['email'],
      },
    ],
    ['user.session_revoked', { sessionUuid: 'bad' }],
    ['user.session_revoked', []],
  ])('rejects incorrect or extra facts for %s', (action, details) => {
    expect(() =>
      registry.validate(
        { action, details, payloadVersion: 1, resourceId: '2' },
        'user',
      ),
    ).toThrow();
  });
});
