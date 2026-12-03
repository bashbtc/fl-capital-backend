import { registerAs, type ConfigType } from '@nestjs/config';
import type { EnvironmentSource } from '../config/configuration.types.js';
import { absolutePathOrNull } from '../config/environment-value.js';

export function parseDocumentsConfig(environment: EnvironmentSource) {
  return Object.freeze({
    storagePath: absolutePathOrNull(environment, 'DOCUMENT_STORAGE_PATH'),
  });
}
export const documentsConfig = registerAs('documents', () =>
  parseDocumentsConfig(process.env),
);
export type RegisteredDocumentsConfig = ConfigType<typeof documentsConfig>;
