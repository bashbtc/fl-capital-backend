import { CustomerPolicy } from './policy/customer.policy.js';
import { Module } from '@nestjs/common';
import { DiscoveryModule } from '@nestjs/core';
import { AccessDeclarationValidator } from './access-declaration.validator.js';
import { SessionPolicy } from './policy/session.policy.js';
import { UserAdministrationPolicy } from './policy/user-administration.policy.js';
import { CapabilityCheckerService } from './service/capability-checker.service.js';

@Module({
  imports: [DiscoveryModule],
  providers: [
    AccessDeclarationValidator,
    CustomerPolicy,
    CapabilityCheckerService,
    SessionPolicy,
    UserAdministrationPolicy,
  ],
  exports: [
    CustomerPolicy,
    CapabilityCheckerService,
    SessionPolicy,
    UserAdministrationPolicy,
  ],
})
export class AccessControlModule {}
