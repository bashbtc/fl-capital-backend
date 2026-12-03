import { CompanyChecksModule } from './company-checks/company-checks.module.js';
import { COMPANY_CHECK_AUDIT } from './company-checks/company-checks.audit.js';
import { companyChecksConfig } from './company-checks/company-checks.config.js';
import { InvestorsModule } from './investors/investors.module.js';
import { INVESTOR_AUDIT_DEFINITIONS } from './investors/investor-audit.definitions.js';
import { OWNERSHIP_AUDIT_DEFINITIONS } from './customers/audit/customer-ownership-audit.definitions.js';
import { CustomersModule } from './customers/customers.module.js';
import { KycModule } from './kyc/kyc.module.js';
import { kycConfig } from './kyc/kyc.config.js';
import { KYC_AUDIT_DEFINITIONS } from './kyc/kyc-audit.definitions.js';
import { DocumentsModule } from './documents/documents.module.js';
import { customersConfig } from './customers/customers.config.js';
import { documentsConfig } from './documents/documents.config.js';
import { CUSTOMER_AUDIT_DEFINITIONS } from './customers/audit/customer-audit.definitions.js';
import { Module } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { AuditModule } from './audit/audit.module.js';
import { USER_AUDIT_DEFINITIONS } from './users/audit/user-audit.definitions.js';
import { IMPERSONATION_AUDIT_DEFINITIONS } from './impersonation/impersonation-audit.definitions.js';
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
    AuditModule.register([
      ...USER_AUDIT_DEFINITIONS,
      ...CUSTOMER_AUDIT_DEFINITIONS,
      ...OWNERSHIP_AUDIT_DEFINITIONS,
      ...KYC_AUDIT_DEFINITIONS,
      ...COMPANY_CHECK_AUDIT,
      ...INVESTOR_AUDIT_DEFINITIONS,
      ...IMPERSONATION_AUDIT_DEFINITIONS,
    ]),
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
        customersConfig,
        documentsConfig,
        kycConfig,
        companyChecksConfig,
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
          genReqId: () => randomUUID(),
          serializers: {
            req(request: { id?: string; method?: string; url?: string }) {
              return {
                id: request.id,
                method: request.method,
                url: request.url?.split('?')[0],
              };
            },
          },
          level: config.logLevel,
          redact: {
            paths: [
              'req.headers.authorization',
              'req.headers.key',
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
    CustomersModule,
    InvestorsModule,
    KycModule,
    CompanyChecksModule,
    DocumentsModule,
  ],
  controllers: [AppController, HealthController],
  providers: [
    AppService,
    RateLimitPolicyResolver,
    { provide: APP_GUARD, useClass: ConfiguredThrottlerGuard },
  ],
})
export class AppModule {}
