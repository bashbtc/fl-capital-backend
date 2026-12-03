import { Module } from '@nestjs/common';
import { ImpersonationModule } from '../impersonation/impersonation.module.js';
import { TypeOrmModule } from '@nestjs/typeorm';
import { RefreshTokenFamilyEntity } from '../auth/entity/refresh-token-family.entity.js';
import { AuthCookieService } from '../auth/service/auth-cookie.service.js';
import { GeoipModule } from '../geoip/geoip.module.js';
import { UserEntity } from '../users/entity/user.entity.js';
import { SessionsController } from './controller/sessions.controller.js';
import { LoginSessionEntity } from './entity/login-session.entity.js';
import { LoginSessionActivityEntity } from './entity/login-session-activity.entity.js';
import { SessionRepository } from './repository/session.repository.js';
import { SessionClientInfoService } from './service/session-client-info.service.js';
import { SessionClientIpService } from './service/session-client-ip.service.js';
import { SessionsService } from './service/sessions.service.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      UserEntity,
      LoginSessionEntity,
      LoginSessionActivityEntity,
      RefreshTokenFamilyEntity,
    ]),
    GeoipModule,
    ImpersonationModule,
  ],
  controllers: [SessionsController],
  providers: [
    AuthCookieService,
    SessionClientInfoService,
    SessionClientIpService,
    SessionRepository,
    SessionsService,
  ],
  exports: [SessionRepository, SessionsService],
})
export class SessionsModule {}
