import { PostgreSqlContainer } from '@testcontainers/postgresql';

export interface StartedTestDatabase {
  getConnectionUri(): string;
  stop(): Promise<unknown>;
}

export const POSTGRES_TEST_IMAGE = 'postgres:18.4-alpine';

export function startPostgresTestContainer(): Promise<StartedTestDatabase> {
  return new PostgreSqlContainer(POSTGRES_TEST_IMAGE)
    .withTmpFs({ '/var/lib/postgresql': 'rw,size=512m' })
    .withDatabase('flcapital_test')
    .withUsername('flcapital_test')
    .withPassword('flcapital_test')
    .withStartupTimeout(45_000)
    .start();
}
