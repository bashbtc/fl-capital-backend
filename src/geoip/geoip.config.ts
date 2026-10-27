import { registerAs, type ConfigType } from '@nestjs/config';
import type { EnvironmentSource } from '../config/configuration.types.js';
import { absolutePathOrNull } from '../config/environment-value.js';

export const GEOIP_CONFIG_KEY = 'geoip';

export interface GeoipConfig {
  readonly databasePath: string | null;
}

export function parseGeoipConfig(environment: EnvironmentSource): GeoipConfig {
  return Object.freeze({
    databasePath: absolutePathOrNull(environment, 'GEOIP_DATABASE_PATH'),
  });
}

export const geoipConfig = registerAs(GEOIP_CONFIG_KEY, (): GeoipConfig =>
  parseGeoipConfig(process.env),
);
export type RegisteredGeoipConfig = ConfigType<typeof geoipConfig>;
