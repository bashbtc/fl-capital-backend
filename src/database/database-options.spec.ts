import { createDatabaseOptions } from './database-options.js';

describe('createDatabaseOptions', () => {
  it('creates non-synchronizing PostgreSQL options without TLS', () => {
    expect(
      createDatabaseOptions({
        url: 'postgresql://local/database',
        ssl: false,
        rejectUnauthorized: true,
      }),
    ).toEqual({
      type: 'postgres',
      url: 'postgresql://local/database',
      ssl: false,
      synchronize: false,
    });
  });

  it('passes the certificate validation policy when TLS is enabled', () => {
    const options = createDatabaseOptions({
      url: 'postgresql://remote/database',
      ssl: true,
      rejectUnauthorized: false,
    }) as { ssl: unknown };
    expect(options.ssl).toEqual({ rejectUnauthorized: false });
  });
});
