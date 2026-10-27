import { registerAs, type ConfigType } from '@nestjs/config';
import type { EnvironmentSource } from '../config/configuration.types.js';
import { integerValue } from '../config/environment-value.js';

export const SESSIONS_CONFIG_KEY = 'sessions';

export interface SessionsConfig {
  readonly touchIntervalSeconds: number;
  readonly retentionDays: number;
  readonly cleanupIntervalSeconds: number;
}

export function parseSessionsConfig(
  environment: EnvironmentSource,
): SessionsConfig {
  return Object.freeze({
    touchIntervalSeconds: integerValue(
      environment,
      'AUTH_SESSION_TOUCH_SECONDS',
      300,
      1,
      86_400,
    ),
    retentionDays: integerValue(
      environment,
      'AUTH_SESSION_RETENTION_DAYS',
      90,
      1,
      3_650,
    ),
    cleanupIntervalSeconds: integerValue(
      environment,
      'AUTH_CLEANUP_INTERVAL_SECONDS',
      86_400,
      1,
      604_800,
    ),
  });
}

export const sessionsConfig = registerAs(
  SESSIONS_CONFIG_KEY,
  (): SessionsConfig => parseSessionsConfig(process.env),
);
export type RegisteredSessionsConfig = ConfigType<typeof sessionsConfig>;
