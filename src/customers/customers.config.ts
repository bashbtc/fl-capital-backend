import { registerAs, type ConfigType } from '@nestjs/config';
import type { EnvironmentSource } from '../config/configuration.types.js';
import { secretList } from '../config/environment-value.js';

export function parseCustomersConfig(environment: EnvironmentSource) {
  return Object.freeze({
    encryptionKeys: secretList(
      environment,
      'CUSTOMER_PII_KEYS',
      'local-only-customer-pii-key-never-use-in-production',
      environment.NODE_ENV === 'production',
    ),
  });
}
export const customersConfig = registerAs('customers', () =>
  parseCustomersConfig(process.env),
);
export type RegisteredCustomersConfig = ConfigType<typeof customersConfig>;
