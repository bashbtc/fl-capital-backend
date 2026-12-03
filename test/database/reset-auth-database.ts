import type { DataSource } from 'typeorm';

export async function resetAuthDatabase(dataSource: DataSource): Promise<void> {
  // Disposable databases only: keep the immutable journal guarded outside this transaction.
  await dataSource.transaction(async (manager) => {
    await manager.query(
      'ALTER TABLE audit.event DISABLE TRIGGER trg_event_no_truncate',
    );
    await manager.query(`TRUNCATE TABLE auth."user" RESTART IDENTITY CASCADE`);
    await manager.query(
      'ALTER TABLE audit.event ENABLE TRIGGER trg_event_no_truncate',
    );
  });
}
