import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AuthenticationModule } from '@nestjs/authentication';
import { AuthorizationModule } from '@nestjs/authorization';
import { ConfigModule } from '@nestjs/config';
import { ThrottlerModule } from '@nestjs/throttler';
import { TypeOrmModule, type TypeOrmModuleOptions } from '@nestjs/typeorm';
import { LoggerModule } from 'nestjs-pino';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { authConfig } from './auth/auth.config.js';
import { AuthModule } from './auth/auth.module.js';
import { createAuthenticationOptions } from './auth/authentication-options.js';
import { AccessControlModule } from './authorization/access-control.module.js';
import { appConfig, type RegisteredAppConfig } from './config/app.config.js';
import { ConfiguredThrottlerGuard } from './config/configured-throttler.guard.js';
import { validateEnvironment } from './config/environment.js';
import { RateLimitPolicyResolver } from './config/rate-limit-policy.resolver.js';
import {
  databaseConfig,
  type RegisteredDatabaseConfig,
} from './database/database.config.js';
import { APPLICATION_ENTITIES } from './database/application-entities.js';
import { createDatabaseOptions } from './database/database-options.js';
import { geoipConfig } from './geoip/geoip.config.js';
import { HealthController } from './health/health.controller.js';
import { sessionsConfig } from './sessions/sessions.config.js';
import { UserAdministrationModule } from './users/user-administration.module.js';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      cache: true,
      validate: validateEnvironment,
      load: [
        appConfig,
        databaseConfig,
        authConfig,
        sessionsConfig,
        geoipConfig,
      ],
    }),
    AuthenticationModule.forRootAsync({
      inject: [authConfig.KEY],
      useFactory: createAuthenticationOptions,
    }),
    AccessControlModule,
    AuthorizationModule.forRoot(),
    ThrottlerModule.forRootAsync({
      inject: [appConfig.KEY],
      useFactory: (config: RegisteredAppConfig) => [
        {
          name: 'default',
          ttl: 60_000,
          limit: config.defaultRateLimitPerMinute,
        },
      ],
    }),
    LoggerModule.forRootAsync({
      inject: [appConfig.KEY],
      useFactory: (config: RegisteredAppConfig) => ({
        pinoHttp: {
          level: config.logLevel,
          redact: {
            paths: [
              'req.headers.authorization',
              'req.headers.cookie',
              'res.headers.set-cookie',
              'req.body.password',
              'req.body.currentPassword',
              'req.body.newPassword',
              'req.body.temporaryPassword',
              'req.body.totpCode',
              'req.body.code',
              'req.body.token',
              'req.body.accessToken',
              'req.body.refreshToken',
              'req.body.secret',
            ],
            censor: '[Redacted]',
          },
        },
      }),
    }),
    TypeOrmModule.forRootAsync({
      inject: [databaseConfig.KEY],
      useFactory: (config: RegisteredDatabaseConfig): TypeOrmModuleOptions => ({
        ...createDatabaseOptions(config),
        entities: [...APPLICATION_ENTITIES],
      }),
    }),
    AuthModule,
    UserAdministrationModule,
  ],
  controllers: [AppController, HealthController],
  providers: [
    AppService,
    RateLimitPolicyResolver,
    { provide: APP_GUARD, useClass: ConfiguredThrottlerGuard },
  ],
})
export class AppModule {}
