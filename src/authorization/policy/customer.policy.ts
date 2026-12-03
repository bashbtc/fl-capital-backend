import { Policy } from '@nestjs/authorization';
import type { AuthPrincipal } from '../../auth/auth.types.js';
import { Capability } from '../capability.js';
import { CapabilityCheckerService } from '../service/capability-checker.service.js';

@Policy()
export class CustomerPolicy {
  constructor(private readonly capabilities: CapabilityCheckerService) {}
  historyRead(user: AuthPrincipal | null): boolean {
    return this.capabilities.allows(user, Capability.CustomerHistoryRead);
  }
  historyReveal(user: AuthPrincipal | null): boolean {
    return (
      this.historyRead(user) &&
      this.capabilities.allows(user, Capability.CustomerHistoryReveal)
    );
  }
  ownershipRead(user: AuthPrincipal | null): boolean {
    return (
      !user?.impersonation &&
      this.capabilities.allows(user, Capability.CustomerOwnershipRead)
    );
  }
  ownershipReveal(user: AuthPrincipal | null): boolean {
    return (
      this.ownershipRead(user) &&
      this.capabilities.allows(user, Capability.CustomerOwnershipReveal)
    );
  }
  ownershipWrite(user: AuthPrincipal | null): boolean {
    return (
      this.ownershipReveal(user) &&
      this.capabilities.allows(user, Capability.CustomerOwnershipWrite)
    );
  }
  read(user: AuthPrincipal | null): boolean {
    return this.capabilities.allows(user, Capability.CustomerRead);
  }
  write(user: AuthPrincipal | null): boolean {
    return this.capabilities.allows(user, Capability.CustomerWrite);
  }
  piiRead(user: AuthPrincipal | null): boolean {
    return this.capabilities.allows(user, Capability.CustomerPiiRead);
  }
  piiWrite(user: AuthPrincipal | null): boolean {
    return this.capabilities.allows(user, Capability.CustomerPiiWrite);
  }
  review(user: AuthPrincipal | null): boolean {
    return this.capabilities.allows(user, Capability.CustomerReview);
  }
  companyCheckAccess(user: AuthPrincipal | null): boolean {
    return !user?.impersonation && this.review(user);
  }
  companyCheckReveal(user: AuthPrincipal | null): boolean {
    return this.companyCheckAccess(user) && this.piiRead(user);
  }
  beorgReveal(user: AuthPrincipal | null): boolean {
    return this.review(user) && this.piiRead(user);
  }
  documentsRead(user: AuthPrincipal | null): boolean {
    return this.capabilities.allows(user, Capability.CustomerDocumentRead);
  }
  documentsWrite(user: AuthPrincipal | null): boolean {
    return this.capabilities.allows(user, Capability.CustomerDocumentWrite);
  }
  generateConsent(user: AuthPrincipal | null): boolean {
    return this.documentsWrite(user) && this.piiRead(user);
  }
  previewConsent(user: AuthPrincipal | null): boolean {
    return this.documentsRead(user) && this.piiRead(user);
  }
  investorWrite(user: AuthPrincipal | null): boolean {
    return this.review(user) && this.documentsWrite(user);
  }
  investorGenerate(user: AuthPrincipal | null): boolean {
    return this.review(user) && this.generateConsent(user);
  }
  investorPreview(user: AuthPrincipal | null): boolean {
    return this.read(user) && this.previewConsent(user);
  }
}
