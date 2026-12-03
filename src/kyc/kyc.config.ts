import { registerAs, type ConfigType } from '@nestjs/config';
import type { EnvironmentSource } from '../config/configuration.types.js';
import {
  booleanValue,
  integerValue,
  nullableString,
  requiredString,
} from '../config/environment-value.js';

export function parseKycConfig(environment: EnvironmentSource) {
  const enabled = booleanValue(environment, 'BEORG_ENABLED', false);
  const credentials = (key: string) => {
    const value = enabled
      ? requiredString(environment, key)
      : nullableString(environment, key);
    if (value && (value.length > 256 || !/^[!-~]+$/u.test(value)))
      throw new Error(`${key} has an invalid format`);
    return value;
  };
  return Object.freeze({
    enabled,
    token: credentials('BEORG_TOKEN'),
    machineUid: credentials('BEORG_MACHINE_UID'),
    projectId: credentials('BEORG_PROJECT_ID'),
    requestTimeoutMs: integerValue(
      environment,
      'BEORG_REQUEST_TIMEOUT_MS',
      20000,
      1000,
      60000,
    ),
    pollIntervalSeconds: integerValue(
      environment,
      'BEORG_POLL_INTERVAL_SECONDS',
      15,
      5,
      120,
    ),
    processingTimeoutSeconds: integerValue(
      environment,
      'BEORG_PROCESSING_TIMEOUT_SECONDS',
      1800,
      120,
      86400,
    ),
  });
}
export const kycConfig = registerAs('kyc', () => parseKycConfig(process.env));
export type RegisteredKycConfig = ConfigType<typeof kycConfig>;
