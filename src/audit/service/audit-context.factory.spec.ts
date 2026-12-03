import {
  AuditContextFactory,
  assertTrustedAuditContext,
} from './audit-context.factory.js';
const sessionUuid = '8a56ff84-62c8-4075-bad7-201b022a6991';
describe('AuditContextFactory', () => {
  const factory = new AuditContextFactory();
  const impersonation = {
    sessionUuid: '019535d9-3df7-79fb-b466-fa907fa17f9e',
    actorUserId: 12,
    actorEmail: 'admin@example.com',
    targetUserId: 34,
    targetEmail: 'user@example.com',
    expiresAt: '2026-11-16T12:00:00Z',
    ended: false,
  };
  it('keeps the authenticated administrator distinct from the effective user', () => {
    const context = factory.fromUser(
      { userId: 34, sessionUuid, impersonation },
      'server-request',
    );
    expect(context).toMatchObject({
      actorKind: 'user',
      userId: 12,
      actorId: '12',
      effectiveUserId: 34,
      sessionUuid,
      impersonationSessionUuid: impersonation.sessionUuid,
    });
    expect(() => assertTrustedAuditContext(context)).not.toThrow();
  });
  it('rejects ended, mismatched and self-impersonation contexts', () => {
    for (const mode of [
      { ...impersonation, ended: true },
      { ...impersonation, targetUserId: 35 },
      { ...impersonation, actorUserId: 34 },
    ])
      expect(() =>
        factory.fromUser(
          { userId: 34, sessionUuid, impersonation: mode },
          'server-request',
        ),
      ).toThrow();
  });
  it('attributes automatic termination to the system without pretending to be the administrator', () => {
    expect(
      factory.fromImpersonationSystem(
        34,
        sessionUuid,
        impersonation.sessionUuid,
        'job-request',
      ),
    ).toMatchObject({
      actorKind: 'system',
      userId: null,
      actorId: 'impersonation-lifecycle',
      effectiveUserId: 34,
      sessionUuid,
      impersonationSessionUuid: impersonation.sessionUuid,
    });
  });
  it('binds ordinary user context to the authenticated user and freezes it', () => {
    const context = factory.fromUser(
      { userId: 12, sessionUuid },
      'server-request',
    );
    expect(context).toMatchObject({
      actorKind: 'user',
      actorId: '12',
      userId: 12,
      effectiveUserId: 12,
      impersonationSessionUuid: null,
    });
    expect(Object.isFrozen(context)).toBe(true);
    expect(() => assertTrustedAuditContext(context)).not.toThrow();
    expect(() => assertTrustedAuditContext({ ...context, userId: 99 })).toThrow(
      'Untrusted audit context',
    );
  });
  it('keeps system and service identity namespaces distinct from human IDs', () => {
    expect(factory.fromSystem('clock', 'job-1')).toMatchObject({
      actorKind: 'system',
      actorId: 'clock',
      userId: null,
      effectiveUserId: null,
      sessionUuid: null,
    });
    expect(factory.fromService('12', 'job-2')).toMatchObject({
      actorKind: 'service',
      actorId: '12',
      userId: null,
    });
  });
  it.each([0, -1, 1.5, 2 ** 40])(
    'rejects invalid authenticated user ID %s',
    (userId) => {
      expect(() =>
        factory.fromUser({ userId, sessionUuid }, 'request'),
      ).toThrow('Invalid audit user ID');
    },
  );
  it('rejects malformed session and correlation identifiers without logging them', () => {
    expect(() =>
      factory.fromUser({ userId: 1, sessionUuid: 'bad' }, 'request'),
    ).toThrow('Invalid audit session ID');
    for (const id of [
      undefined,
      null,
      4,
      '',
      ' leading',
      '\n',
      'x'.repeat(129),
    ])
      expect(() => factory.fromUser({ userId: 1, sessionUuid }, id)).toThrow(
        'Invalid audit identifier',
      );
  });
});
