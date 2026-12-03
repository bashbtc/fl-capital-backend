import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { TypeOrmModule, type TypeOrmModuleOptions } from '@nestjs/typeorm';
import { authConfig } from '../../auth/auth.config.js';
import {
  databaseConfig,
  type RegisteredDatabaseConfig,
} from '../../database/database.config.js';
import { APPLICATION_ENTITIES } from '../../database/application-entities.js';
import { createDatabaseOptions } from '../../database/database-options.js';
import { UsersModule } from '../users.module.js';
import { AuditModule } from '../../audit/audit.module.js';
import { USER_AUDIT_DEFINITIONS } from '../audit/user-audit.definitions.js';
import { UserAdministrationRepository } from '../repository/user-administration.repository.js';
import { AdministratorBootstrapService } from './administrator-bootstrap.service.js';

@Module({
  imports: [
    AuditModule.register(USER_AUDIT_DEFINITIONS),
    ConfigModule.forRoot({
      isGlobal: true,
      cache: true,
      // The named factories validate settings after .env is loaded. A partial
      // validate() result would hide file-only secrets from those factories.
      load: [databaseConfig, authConfig],
    }),
    TypeOrmModule.forRootAsync({
      inject: [databaseConfig.KEY],
      useFactory: (config: RegisteredDatabaseConfig): TypeOrmModuleOptions => ({
        ...createDatabaseOptions(config),
        entities: [...APPLICATION_ENTITIES],
        retryAttempts: 1,
      }),
    }),
    UsersModule,
  ],
  providers: [AdministratorBootstrapService, UserAdministrationRepository],
})
export class AdministratorBootstrapModule {}
