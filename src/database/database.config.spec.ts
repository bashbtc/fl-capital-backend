import { parseDatabaseConfig } from './database.config.js';

describe('parseDatabaseConfig', () => {
  it('normalizes PostgreSQL connection settings', () => {
    expect(
      parseDatabaseConfig({
        DATABASE_URL: 'postgres://user:password@localhost/database',
        DATABASE_SSL: 'true',
        DATABASE_SSL_REJECT_UNAUTHORIZED: 'false',
      }),
    ).toEqual({
      url: 'postgres://user:password@localhost/database',
      ssl: true,
      rejectUnauthorized: false,
    });
  });

  it('requires a PostgreSQL URL and strict booleans', () => {
    expect(() => parseDatabaseConfig({})).toThrow('DATABASE_URL is required');
    expect(() =>
      parseDatabaseConfig({ DATABASE_URL: 'https://example.com/database' }),
    ).toThrow('valid PostgreSQL URL');
    expect(() =>
      parseDatabaseConfig({
        DATABASE_URL: 'postgresql://localhost/database',
        DATABASE_SSL: 'yes',
      }),
    ).toThrow('DATABASE_SSL');
  });
});
