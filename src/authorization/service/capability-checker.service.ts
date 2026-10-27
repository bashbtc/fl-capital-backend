import { Injectable } from '@nestjs/common';
import { isMfaAuthentication } from '../../auth/authentication-method.js';
import type { AuthPrincipal } from '../../auth/auth.types.js';
import { ALLOWED_ROLES_BY_CAPABILITY } from '../capability-roles.js';
import { isCapability, type Capability } from '../capability.js';
import { isRoleCode, type RoleCode } from '../role-code.js';

@Injectable()
export class CapabilityCheckerService {
  roleAllows(roleCode: unknown, capability: unknown): boolean {
    if (!isRoleCode(roleCode) || !isCapability(capability)) {
      return false;
    }
    return ALLOWED_ROLES_BY_CAPABILITY[capability].includes(roleCode);
  }

  allows(user: AuthPrincipal | null, capability: Capability): boolean {
    return (
      isMfaAuthentication(user?.authenticationMethods) &&
      this.roleAllows(user?.role?.code, capability)
    );
  }

  capabilitiesFor(roleCode: RoleCode): Capability[] {
    return (Object.keys(ALLOWED_ROLES_BY_CAPABILITY) as Capability[]).filter(
      (capability) =>
        ALLOWED_ROLES_BY_CAPABILITY[capability].includes(roleCode),
    );
  }
}
