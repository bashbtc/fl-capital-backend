import { DataSource } from 'typeorm';
import { UserEntity } from '../entity/user.entity.js';
import type { VerifiedUserNames } from '../user-profile.js';

export class UserNameBackfillRepository {
  constructor(private readonly dataSource: DataSource) {}

  async countInvalidNamesIncludingDeleted(): Promise<number> {
    const rows = await this.dataSource.query<Array<{ count: number }>>(`
      SELECT count(*)::integer AS count FROM auth."user"
      WHERE first_name IS NULL OR btrim(first_name) = ''
         OR middle_name IS NULL OR btrim(middle_name) = ''
         OR last_name IS NULL OR btrim(last_name) = ''
    `);
    return rows[0]?.count ?? 0;
  }

  // Explicit maintenance use: verified names must cover retained deleted accounts too.
  async applyVerifiedNamesIncludingDeleted(
    rows: readonly VerifiedUserNames[],
    apply: boolean,
  ): Promise<{ checked: number; changed: number }> {
    return this.dataSource.transaction(async (manager) => {
      let changed = 0;
      for (const row of [...rows].sort((a, b) => a.userId - b.userId)) {
        const user = await manager
          .getRepository(UserEntity)
          .createQueryBuilder('user')
          .withDeleted()
          .where('user.user_id = :id', { id: row.userId })
          .setLock('pessimistic_write')
          .getOne();
        if (!user)
          throw new Error(
            'Backfill contains an unknown account; no changes committed.',
          );
        if (
          user.firstName === row.firstName &&
          user.middleName === row.middleName &&
          user.lastName === row.lastName
        )
          continue;
        if (
          user.updatedAt.getTime() !== new Date(row.expectedUpdatedAt).getTime()
        )
          throw new Error('Backfill version conflict; no changes committed.');
        changed++;
        if (apply)
          await manager.query(
            `UPDATE auth."user" SET first_name = $1, middle_name = $2, last_name = $3, updated_at = $4 WHERE user_id = $5`,
            [
              row.firstName,
              row.middleName,
              row.lastName,
              new Date(Math.max(Date.now(), user.updatedAt.getTime() + 1)),
              row.userId,
            ],
          );
      }
      return { checked: rows.length, changed };
    });
  }
}
