import type { AuthPrincipal } from '../../auth/auth.types.js';
import { ALLOWED_ROLES_BY_CAPABILITY } from '../capability-roles.js';
import { Capability } from '../capability.js';
import { RoleCode } from '../role-code.js';
import { CapabilityCheckerService } from './capability-checker.service.js';

describe('CapabilityCheckerService', () => {
  const checker = new CapabilityCheckerService();

  it('defines exactly one allowlist for every declared capability', () => {
    expect(Object.keys(ALLOWED_ROLES_BY_CAPABILITY).sort()).toEqual(
      Object.values(Capability).sort(),
    );
  });

  it.each([
    Capability.UserProvision,
    Capability.UserRead,
    Capability.UserUpdate,
    Capability.UserAssignAdministrator,
    Capability.UserBlock,
    Capability.UserResetPassword,
    Capability.UserResetMfa,
    Capability.UserSessionRead,
    Capability.UserSessionRevoke,
    Capability.UserImpersonate,
  ])('allows an administrator to use %s', (capability) => {
    expect(checker.roleAllows(RoleCode.Administrator, capability)).toBe(true);
    expect(checker.allows(principal(RoleCode.Administrator), capability)).toBe(
      true,
    );
  });

  it.each([
    Capability.UserProvision,
    Capability.UserResetPassword,
    Capability.UserResetMfa,
  ])('denies an ordinary user from using %s', (capability) => {
    expect(checker.roleAllows(RoleCode.User, capability)).toBe(false);
    expect(checker.allows(principal(RoleCode.User), capability)).toBe(false);
  });

  it('derives capabilities from the capability-indexed allowlist', () => {
    expect(checker.capabilitiesFor(RoleCode.Administrator)).toEqual([
      Capability.CustomerHistoryRead,
      Capability.CustomerHistoryReveal,
      Capability.CustomerOwnershipRead,
      Capability.CustomerOwnershipReveal,
      Capability.CustomerOwnershipWrite,
      Capability.CustomerRead,
      Capability.CustomerWrite,
      Capability.CustomerPiiRead,
      Capability.CustomerPiiWrite,
      Capability.CustomerReview,
      Capability.CustomerDocumentRead,
      Capability.CustomerDocumentWrite,
      Capability.UserProvision,
      Capability.UserRead,
      Capability.UserUpdate,
      Capability.UserAssignAdministrator,
      Capability.UserBlock,
      Capability.UserResetPassword,
      Capability.UserResetMfa,
      Capability.UserSessionRead,
      Capability.UserSessionRevoke,
      Capability.UserImpersonate,
    ]);
    expect(checker.capabilitiesFor(RoleCode.User)).toEqual([]);
  });

  it('fails closed for unknown roles, capabilities, and authentication state', () => {
    expect(checker.roleAllows('unknown', Capability.UserProvision)).toBe(false);
    expect(checker.roleAllows(RoleCode.Administrator, 'unknown')).toBe(false);
    expect(checker.allows(null, Capability.UserProvision)).toBe(false);
    expect(checker.allows({} as AuthPrincipal, Capability.UserProvision)).toBe(
      false,
    );
    expect(
      checker.allows(
        principal(RoleCode.Administrator, ['pwd']),
        Capability.UserProvision,
      ),
    ).toBe(false);
    expect(
      checker.allows(
        principal(RoleCode.Administrator, ['mfa', 'pwd'] as never),
        Capability.UserProvision,
      ),
    ).toBe(false);
    expect(
      checker.allows(
        principal(RoleCode.Administrator, ['pwd', 'mfa', 'mfa'] as never),
        Capability.UserProvision,
      ),
    ).toBe(false);
  });
});

function principal(
  roleCode: AuthPrincipal['role']['code'] = RoleCode.User,
  authenticationMethods: AuthPrincipal['authenticationMethods'] = [
    'pwd',
    'mfa',
  ],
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
