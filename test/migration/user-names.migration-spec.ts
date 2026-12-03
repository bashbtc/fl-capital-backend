import { DataSource } from 'typeorm';
import { CreateAuthSchema1792182681849 } from '../../src/database/migrations/1792182681849-CreateAuthSchema.js';
import { AddUserManagement1794339387104 } from '../../src/database/migrations/1794339387104-AddUserManagement.js';
import { RequireUserNames1794614400000 } from '../../src/database/migrations/1794614400000-RequireUserNames.js';
import { UserNameBackfillRepository } from '../../src/users/repository/user-name-backfill.repository.js';
import { createTestDataSource } from '../database/test-data-source.js';
import {
  startPostgresTestContainer,
  type StartedTestDatabase,
} from '../database/postgres-test-container.js';

describe('verified legacy user-name migration', () => {
  let container: StartedTestDatabase;
  let dataSource: DataSource;
  beforeAll(async () => {
    container = await startPostgresTestContainer();
    dataSource = createTestDataSource(container.getConnectionUri());
    await dataSource.initialize();
  });
  afterAll(async () => {
    await dataSource?.destroy();
    await container?.stop();
  });
  it('requires verified retained names before finalization and preserves them on revert/reapply', async () => {
    const runner = dataSource.createQueryRunner();
    try {
      await new CreateAuthSchema1792182681849().up(runner);
      const legacy = await dataSource.query<
        Array<{ user_id: number; updated_at: Date }>
      >(`
        INSERT INTO auth."user" (email, role_id, password_hash, deleted_at)
        VALUES ('legacy@example.com', 2, 'synthetic-unused-hash', now()) RETURNING user_id, updated_at
      `);
      await new AddUserManagement1794339387104().up(runner);
      const final = new RequireUserNames1794614400000();
      await expect(final.up(runner)).rejects.toThrow('backfill is required');
      const repository = new UserNameBackfillRepository(dataSource);
      expect(await repository.countInvalidNamesIncludingDeleted()).toBe(1);
      await repository.applyVerifiedNamesIncludingDeleted(
        [
          {
            userId: legacy[0]!.user_id,
            expectedUpdatedAt: legacy[0]!.updated_at.toISOString(),
            firstName: 'Verified',
            middleName: 'Verified',
            lastName: 'Verified',
          },
        ],
        true,
      );
      await final.up(runner);
      const columns = await dataSource.query<Array<{ is_nullable: string }>>(
        `SELECT is_nullable FROM information_schema.columns WHERE table_schema='auth' AND table_name='user' AND column_name IN ('first_name','middle_name','last_name')`,
      );
      expect(columns.map((column) => column.is_nullable)).toEqual([
        'NO',
        'NO',
        'NO',
      ]);
      await expect(
        dataSource.query(`UPDATE auth."user" SET middle_name = NULL`),
      ).rejects.toThrow();
      await expect(
        dataSource.query(`UPDATE auth."user" SET middle_name = '  '`),
      ).rejects.toThrow();
      await final.down(runner);
      await final.up(runner);
      const names = await dataSource.query<
        Array<{ first_name: string; deleted_at: Date | null }>
      >(`SELECT first_name, deleted_at FROM auth."user"`);
      expect(names[0]).toMatchObject({
        first_name: 'Verified',
        deleted_at: expect.any(Date),
      });
    } finally {
      await runner.release();
    }
  });
});
