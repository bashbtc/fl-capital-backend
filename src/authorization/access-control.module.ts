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
    CapabilityCheckerService,
    SessionPolicy,
    UserAdministrationPolicy,
  ],
  exports: [CapabilityCheckerService, SessionPolicy, UserAdministrationPolicy],
})
export class AccessControlModule {}
