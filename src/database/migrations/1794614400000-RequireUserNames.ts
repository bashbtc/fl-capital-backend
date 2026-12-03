import type { MigrationInterface, QueryRunner } from 'typeorm';

export class RequireUserNames1794614400000 implements MigrationInterface {
  name = 'RequireUserNames1794614400000';

  async up(queryRunner: QueryRunner): Promise<void> {
    const rows = (await queryRunner.query(`
      SELECT count(*)::integer AS count FROM auth."user"
      WHERE first_name IS NULL OR btrim(first_name) = ''
         OR middle_name IS NULL OR btrim(middle_name) = ''
         OR last_name IS NULL OR btrim(last_name) = ''
    `)) as Array<{ count: number }>;
    if (rows[0]?.count)
      throw new Error(
        'Verified user-name backfill is required before finalization.',
      );
    await queryRunner.query(`
      ALTER TABLE auth."user"
        VALIDATE CONSTRAINT chk_user_first_name_present;
      ALTER TABLE auth."user"
        VALIDATE CONSTRAINT chk_user_middle_name_present;
      ALTER TABLE auth."user"
        VALIDATE CONSTRAINT chk_user_last_name_present;
      ALTER TABLE auth."user"
        ALTER COLUMN first_name SET NOT NULL,
        ALTER COLUMN middle_name SET NOT NULL,
        ALTER COLUMN last_name SET NOT NULL;
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE auth."user"
        ALTER COLUMN first_name DROP NOT NULL,
        ALTER COLUMN middle_name DROP NOT NULL,
        ALTER COLUMN last_name DROP NOT NULL;
    `);
  }
}
