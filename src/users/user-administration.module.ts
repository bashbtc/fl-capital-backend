import { Module } from '@nestjs/common';
import { MfaLifecycleRepository } from '../auth/repository/mfa-lifecycle.repository.js';
import { AccessControlModule } from '../authorization/access-control.module.js';
import { SessionsModule } from '../sessions/sessions.module.js';
import { UsersController } from './controller/users.controller.js';
import { UserAdministrationRepository } from './repository/user-administration.repository.js';
import { UserAdministrationService } from './service/user-administration.service.js';
import { UserActivityRepository } from './repository/user-activity.repository.js';
import { UsersModule } from './users.module.js';

@Module({
  imports: [UsersModule, AccessControlModule, SessionsModule],
  controllers: [UsersController],
  providers: [
    UserActivityRepository,
    UserAdministrationService,
    UserAdministrationRepository,
    MfaLifecycleRepository,
  ],
})
export class UserAdministrationModule {}
