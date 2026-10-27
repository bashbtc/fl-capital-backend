import type { DataSource } from 'typeorm';

export async function resetAuthDatabase(dataSource: DataSource): Promise<void> {
  await dataSource.query(`TRUNCATE TABLE auth."user" RESTART IDENTITY CASCADE`);
}
