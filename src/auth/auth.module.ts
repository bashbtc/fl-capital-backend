import { Module } from '@nestjs/common';
import { ImpersonationModule } from '../impersonation/impersonation.module.js';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SessionsModule } from '../sessions/sessions.module.js';
import { SessionRetentionRepository } from '../sessions/repository/session-retention.repository.js';
import { SessionCleanupService } from '../sessions/service/session-cleanup.service.js';
import { UsersModule } from '../users/users.module.js';
import { AuthenticationController } from './controller/authentication.controller.js';
import { MfaController } from './controller/mfa.controller.js';
import { PasswordController } from './controller/password.controller.js';
import { MfaAuthenticatorEntity } from './entity/mfa-authenticator.entity.js';
import { MfaFailureEntity } from './entity/mfa-failure.entity.js';
import { RefreshTokenEntity } from './entity/refresh-token.entity.js';
import { RefreshTokenFamilyEntity } from './entity/refresh-token-family.entity.js';
import { CookieJwtAuthenticationProvider } from './provider/cookie-jwt-authentication.provider.js';
import { MfaAuthenticatorRepository } from './repository/mfa-authenticator.repository.js';
import { MfaFailureRepository } from './repository/mfa-failure.repository.js';
import { RefreshTokenRepository } from './repository/refresh-token.repository.js';
import { AuthCookieService } from './service/auth-cookie.service.js';
import { AccessTokenVerifierService } from './service/access-token-verifier.service.js';
import { AuthenticationTelemetryService } from './service/authentication-telemetry.service.js';
import { AuthenticationService } from './service/authentication.service.js';
import { TypeormAuthenticationStore } from './store/typeorm-authentication.store.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      RefreshTokenFamilyEntity,
      RefreshTokenEntity,
      MfaAuthenticatorEntity,
      MfaFailureEntity,
    ]),
    UsersModule,
    SessionsModule,
    ImpersonationModule,
  ],
  controllers: [AuthenticationController, PasswordController, MfaController],
  providers: [
    AccessTokenVerifierService,
    AuthCookieService,
    AuthenticationService,
    AuthenticationTelemetryService,
    CookieJwtAuthenticationProvider,
    RefreshTokenRepository,
    MfaAuthenticatorRepository,
    MfaFailureRepository,
    SessionRetentionRepository,
    SessionCleanupService,
    TypeormAuthenticationStore,
  ],
})
export class AuthModule {}
