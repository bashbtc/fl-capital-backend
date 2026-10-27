import type { TypeOrmModuleOptions } from '@nestjs/typeorm';
import type { DataSourceOptions } from 'typeorm';
import type { DatabaseConfig } from './database.config.js';

export function createDatabaseOptions(
  settings: DatabaseConfig,
): TypeOrmModuleOptions & DataSourceOptions {
  return {
    type: 'postgres',
    url: settings.url,
    ssl: settings.ssl
      ? { rejectUnauthorized: settings.rejectUnauthorized }
      : false,
    synchronize: false,
  };
}
