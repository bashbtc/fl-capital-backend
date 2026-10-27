import type { AuthPrincipal } from '../../auth/auth.types.js';
import { RoleCode } from '../role-code.js';
import { SessionPolicy } from './session.policy.js';

describe('SessionPolicy', () => {
  const policy = new SessionPolicy();
  const enrollmentUser = principal(['pwd']);
  const authenticatedUser = principal(['pwd', 'mfa']);

  it('allows minimal identity access for either canonical session state', () => {
    expect(policy.sessionIdentity(enrollmentUser)).toBe(true);
    expect(policy.sessionIdentity(authenticatedUser)).toBe(true);
    expect(policy.sessionIdentity(null)).toBe(false);
  });

  it('limits MFA enrollment to password-only sessions', () => {
    expect(policy.mfaEnrollment(enrollmentUser)).toBe(true);
    expect(policy.mfaEnrollment(authenticatedUser)).toBe(false);
    expect(policy.mfaEnrollment(null)).toBe(false);
  });

  it('requires password and MFA for general authenticated routes', () => {
    expect(policy.authenticated(enrollmentUser)).toBe(false);
    expect(policy.authenticated(authenticatedUser)).toBe(true);
    expect(policy.authenticated(null)).toBe(false);
  });

  it.each([
    { methods: [] },
    { methods: ['mfa'] },
    { methods: ['mfa', 'pwd'] },
    { methods: ['pwd', 'pwd'] },
    { methods: ['pwd', 'mfa', 'sms'] },
  ])(
    'fails closed for malformed authentication methods $methods',
    ({ methods }) => {
      const user = {
        ...authenticatedUser,
        authenticationMethods: methods,
      } as unknown as AuthPrincipal;

      expect(policy.sessionIdentity(user)).toBe(false);
      expect(policy.mfaEnrollment(user)).toBe(false);
      expect(policy.authenticated(user)).toBe(false);
    },
  );
});

function principal(
  authenticationMethods: AuthPrincipal['authenticationMethods'],
): AuthPrincipal {
  return {
    userId: 1,
    email: 'user@example.com',
    sessionUuid: '76ce3fdd-9e35-46b8-b42b-0587c09591c9',
    role: { roleId: 1, code: RoleCode.User, name: 'User' },
    authenticationMethods,
    mfaEnrollmentRequired: authenticationMethods.length === 1,
  };
}
