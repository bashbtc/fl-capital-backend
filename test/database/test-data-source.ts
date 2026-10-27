import { DataSource } from 'typeorm';
import { APPLICATION_ENTITIES } from '../../src/database/application-entities.js';
import { createDatabaseOptions } from '../../src/database/database-options.js';
import { CreateAuthSchema1792182681849 } from '../../src/database/migrations/1792182681849-CreateAuthSchema.js';

export function createTestDataSource(url: string): DataSource {
  return new DataSource({
    ...createDatabaseOptions({
      url,
      ssl: false,
      rejectUnauthorized: true,
    }),
    entities: [...APPLICATION_ENTITIES],
    migrations: [CreateAuthSchema1792182681849],
  });
}
