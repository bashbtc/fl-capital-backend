import { Policy } from '@nestjs/authorization';
import type { AuthPrincipal } from '../../auth/auth.types.js';
import { Capability } from '../capability.js';
import { CapabilityCheckerService } from '../service/capability-checker.service.js';

@Policy()
export class UserAdministrationPolicy {
  constructor(private readonly capabilities: CapabilityCheckerService) {}

  provision(user: AuthPrincipal | null): boolean {
    return this.capabilities.allows(user, Capability.UserProvision);
  }

  read(user: AuthPrincipal | null): boolean {
    return this.capabilities.allows(user, Capability.UserRead);
  }

  update(user: AuthPrincipal | null): boolean {
    return this.capabilities.allows(user, Capability.UserUpdate);
  }

  block(user: AuthPrincipal | null): boolean {
    return this.capabilities.allows(user, Capability.UserBlock);
  }

  resetPassword(user: AuthPrincipal | null): boolean {
    return this.capabilities.allows(user, Capability.UserResetPassword);
  }

  resetMfa(user: AuthPrincipal | null): boolean {
    return this.capabilities.allows(user, Capability.UserResetMfa);
  }

  readSessions(user: AuthPrincipal | null): boolean {
    return this.capabilities.allows(user, Capability.UserSessionRead);
  }

  revokeSession(user: AuthPrincipal | null): boolean {
    return this.capabilities.allows(user, Capability.UserSessionRevoke);
  }

  impersonate(user: AuthPrincipal | null): boolean {
    return (
      !user?.impersonation &&
      this.capabilities.allows(user, Capability.UserImpersonate)
    );
  }
}
