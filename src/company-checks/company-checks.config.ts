import { registerAs, type ConfigType } from '@nestjs/config';
import {
  booleanValue,
  integerValue,
  nullableString,
  requiredString,
} from '../config/environment-value.js';
import type { EnvironmentSource } from '../config/configuration.types.js';

export function parseCompanyChecksConfig(environment: EnvironmentSource) {
  const enabled = booleanValue(environment, 'FOCUS_ENABLED', false);
  const apiKey = enabled
    ? requiredString(environment, 'FOCUS_API_KEY')
    : nullableString(environment, 'FOCUS_API_KEY');
  if (apiKey && (apiKey.length > 256 || !/^[!-~]+$/u.test(apiKey)))
    throw new Error('FOCUS_API_KEY has an invalid format');
  return Object.freeze({
    enabled,
    apiKey,
    timeoutMs: integerValue(
      environment,
      'FOCUS_REQUEST_TIMEOUT_MS',
      20000,
      1000,
      60000,
    ),
    dailyBudget: integerValue(
      environment,
      'FOCUS_DAILY_REQUEST_BUDGET',
      100,
      1,
      500000,
    ),
  });
}

export const companyChecksConfig = registerAs('companyChecks', () =>
  parseCompanyChecksConfig(process.env),
);
export type RegisteredCompanyChecksConfig = ConfigType<
  typeof companyChecksConfig
>;
