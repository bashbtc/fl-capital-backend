import type { MigrationInterface, QueryRunner } from 'typeorm';

/** The earlier customer-file migration was applied on DEV before rollback. */
export class UseDocumentStorageLifecycle1795392000000 implements MigrationInterface {
  name = 'UseDocumentStorageLifecycle1795392000000';
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TYPE crm.document_state RENAME VALUE 'pending_scan' TO 'pending_storage';
      ALTER TABLE crm.document_file RENAME COLUMN scan_message TO storage_error;
      COMMENT ON COLUMN crm.document_file.storage_error IS 'Storage lifecycle error; never an antivirus verdict.';
    `);
  }
  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE crm.document_file RENAME COLUMN storage_error TO scan_message;
      COMMENT ON COLUMN crm.document_file.scan_message IS 'Scan message.';
      ALTER TYPE crm.document_state RENAME VALUE 'pending_storage' TO 'pending_scan';
    `);
  }
}
