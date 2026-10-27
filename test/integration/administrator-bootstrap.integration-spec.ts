import type { INestApplicationContext } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { DataSource } from 'typeorm';
import type { UsersService } from '../../src/users/service/users.service.js';
import {
  startPostgresTestContainer,
  type StartedTestDatabase,
} from '../database/postgres-test-container.js';
import { createTestDataSource } from '../database/test-data-source.js';

describe('administrator bootstrap', () => {
  let database: StartedTestDatabase;
  let app: INestApplicationContext | undefined;
  const originalDatabaseUrl = process.env.DATABASE_URL;
  const originalNodeEnvironment = process.env.NODE_ENV;

  beforeAll(async () => {
    database = await startPostgresTestContainer();
    process.env.DATABASE_URL = database.getConnectionUri();
    process.env.NODE_ENV = 'test';

    const migrationSource = createTestDataSource(database.getConnectionUri());
    await migrationSource.initialize();
    await migrationSource.runMigrations();
    await migrationSource.destroy();
  });

  afterAll(async () => {
    await app?.close();
    await database?.stop();
    restoreEnvironment('DATABASE_URL', originalDatabaseUrl);
    restoreEnvironment('NODE_ENV', originalNodeEnvironment);
  });

  it('starts the focused context and provisions an administrator', async () => {
    const [{ AdministratorBootstrapModule }, { UsersService }] =
      await Promise.all([
        import('../../src/users/bootstrap/administrator-bootstrap.module.js'),
        import('../../src/users/service/users.service.js'),
      ]);
    app = await NestFactory.createApplicationContext(
      AdministratorBootstrapModule,
      { logger: false },
    );

    const result = await app
      .get<UsersService>(UsersService)
      .provision('administrator@example.com', 'administrator');

    expect(result.user).toMatchObject({
      email: 'administrator@example.com',
      mustChangePassword: true,
      role: expect.objectContaining({ code: 'administrator' }),
    });
    expect(result.temporaryPassword).not.toBe('');
    expect(result.user.temporaryPasswordExpiresAt).toBeInstanceOf(Date);
    expect(app.get(DataSource).isInitialized).toBe(true);
  });
});

function restoreEnvironment(key: string, value: string | undefined): void {
  if (value === undefined) {
    delete process.env[key];
  } else {
    process.env[key] = value;
  }
}
