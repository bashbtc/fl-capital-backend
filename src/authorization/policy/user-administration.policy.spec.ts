import type { AuthPrincipal } from '../../auth/auth.types.js';
import { CapabilityCheckerService } from '../service/capability-checker.service.js';
import { RoleCode } from '../role-code.js';
import { UserAdministrationPolicy } from './user-administration.policy.js';

describe('UserAdministrationPolicy', () => {
  const policy = new UserAdministrationPolicy(new CapabilityCheckerService());

  it('allows every user-administration ability to a fully authenticated administrator', () => {
    const administrator = principal(RoleCode.Administrator, ['pwd', 'mfa']);

    expect(policy.provision(administrator)).toBe(true);
    expect(policy.resetPassword(administrator)).toBe(true);
    expect(policy.resetMfa(administrator)).toBe(true);
  });

  it.each([
    ['ordinary user', principal(RoleCode.User, ['pwd', 'mfa'])],
    ['enrollment administrator', principal(RoleCode.Administrator, ['pwd'])],
    ['guest', null],
  ])('denies every ability to an %s', (_label, user) => {
    expect(policy.provision(user)).toBe(false);
    expect(policy.resetPassword(user)).toBe(false);
    expect(policy.resetMfa(user)).toBe(false);
  });
});

function principal(
  roleCode: AuthPrincipal['role']['code'],
  authenticationMethods: AuthPrincipal['authenticationMethods'],
): AuthPrincipal {
  return {
    userId: 1,
    email: 'user@example.com',
    sessionUuid: '76ce3fdd-9e35-46b8-b42b-0587c09591c9',
    role: { roleId: 1, code: roleCode, name: roleCode },
    authenticationMethods,
    mfaEnrollmentRequired: authenticationMethods.length === 1,
  };
}
