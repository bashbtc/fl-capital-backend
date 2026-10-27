import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { TypeOrmModule, type TypeOrmModuleOptions } from '@nestjs/typeorm';
import { authConfig, parseAuthConfig } from '../../auth/auth.config.js';
import type { EnvironmentSource } from '../../config/configuration.types.js';
import {
  databaseConfig,
  parseDatabaseConfig,
  type RegisteredDatabaseConfig,
} from '../../database/database.config.js';
import { APPLICATION_ENTITIES } from '../../database/application-entities.js';
import { createDatabaseOptions } from '../../database/database-options.js';
import { UsersModule } from '../users.module.js';

function validateAdministratorEnvironment(environment: EnvironmentSource) {
  const database = parseDatabaseConfig(environment);
  const auth = parseAuthConfig(environment);
  return {
    DATABASE_URL: database.url,
    DATABASE_SSL: database.ssl,
    DATABASE_SSL_REJECT_UNAUTHORIZED: database.rejectUnauthorized,
    AUTH_TEMPORARY_PASSWORD_SECONDS: auth.temporaryPasswordSeconds,
  };
}

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      cache: true,
      validate: validateAdministratorEnvironment,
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
})
export class AdministratorBootstrapModule {}
