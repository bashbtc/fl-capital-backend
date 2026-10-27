import { registerAs, type ConfigType } from '@nestjs/config';
import type { EnvironmentSource } from '../config/configuration.types.js';
import { booleanValue, postgresqlUrl } from '../config/environment-value.js';

export const DATABASE_CONFIG_KEY = 'database';

export interface DatabaseConfig {
  readonly url: string;
  readonly ssl: boolean;
  readonly rejectUnauthorized: boolean;
}

export function parseDatabaseConfig(
  environment: EnvironmentSource,
): DatabaseConfig {
  return Object.freeze({
    url: postgresqlUrl(environment),
    ssl: booleanValue(environment, 'DATABASE_SSL', false),
    rejectUnauthorized: booleanValue(
      environment,
      'DATABASE_SSL_REJECT_UNAUTHORIZED',
      true,
    ),
  });
}

export const databaseConfig = registerAs(
  DATABASE_CONFIG_KEY,
  (): DatabaseConfig => parseDatabaseConfig(process.env),
);
export type RegisteredDatabaseConfig = ConfigType<typeof databaseConfig>;
