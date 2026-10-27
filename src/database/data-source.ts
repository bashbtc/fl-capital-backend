import 'dotenv/config';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DataSource } from 'typeorm';
import { APPLICATION_ENTITIES } from './application-entities.js';
import { parseDatabaseConfig } from './database.config.js';
import { createDatabaseOptions } from './database-options.js';

const directory = fileURLToPath(new URL('.', import.meta.url));
const extension = import.meta.url.endsWith('.ts') ? 'ts' : 'js';

export default new DataSource({
  ...createDatabaseOptions(parseDatabaseConfig(process.env)),
  entities: [...APPLICATION_ENTITIES],
  migrations: [join(directory, 'migrations', `*.${extension}`)],
});
