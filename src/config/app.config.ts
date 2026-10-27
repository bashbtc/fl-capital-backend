import { registerAs, type ConfigType } from '@nestjs/config';
import {
  LOG_LEVELS,
  NODE_ENVIRONMENTS,
  type EnvironmentSource,
  type LogLevel,
  type NodeEnvironment,
  type TrustProxy,
} from './configuration.types.js';
import {
  booleanValue,
  enumValue,
  exactOrigins,
  integerValue,
  trustProxyValue,
} from './environment-value.js';

export const APP_CONFIG_KEY = 'app';

export interface AppConfig {
  readonly nodeEnvironment: NodeEnvironment;
  readonly port: number;
  readonly logLevel: LogLevel;
  readonly apiDocsEnabled: boolean;
  readonly frontendOrigins: readonly string[];
  readonly trustProxy: TrustProxy;
  readonly defaultRateLimitPerMinute: number;
}

export function parseAppConfig(environment: EnvironmentSource): AppConfig {
  const nodeEnvironment = enumValue(
    environment,
    'NODE_ENV',
    NODE_ENVIRONMENTS,
    'development',
  );
  const apiDocsEnabled = booleanValue(environment, 'API_DOCS_ENABLED', false);
  if (nodeEnvironment === 'production' && apiDocsEnabled) {
    throw new Error('API_DOCS_ENABLED must be false in production');
  }
  return Object.freeze({
    nodeEnvironment,
    port: integerValue(environment, 'PORT', 3000, 1, 65_535),
    logLevel: enumValue(environment, 'LOG_LEVEL', LOG_LEVELS, 'info'),
    apiDocsEnabled,
    frontendOrigins: exactOrigins(environment),
    trustProxy: trustProxyValue(environment),
    defaultRateLimitPerMinute: integerValue(
      environment,
      'RATE_LIMIT_DEFAULT_PER_MINUTE',
      120,
      1,
      100_000,
    ),
  });
}

export const appConfig = registerAs(APP_CONFIG_KEY, (): AppConfig =>
  parseAppConfig(process.env),
);
export type RegisteredAppConfig = ConfigType<typeof appConfig>;
