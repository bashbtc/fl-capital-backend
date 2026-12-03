import type { MigrationInterface, QueryRunner } from 'typeorm';
export class AddCustomerAuditSnapshots1795478400000 implements MigrationInterface {
  name = 'AddCustomerAuditSnapshots1795478400000';
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE crm.customer_wallet DROP CONSTRAINT customer_wallet_customer_id_network_canonical_address_key;
    CREATE UNIQUE INDEX uq_customer_wallet_active ON crm.customer_wallet(customer_id,network,canonical_address) WHERE deleted_at IS NULL;
    CREATE TABLE crm.customer_audit_snapshot (
      customer_audit_snapshot_id uuid PRIMARY KEY, customer_id integer NOT NULL,
      encrypted_changes text NOT NULL, created_by integer NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now(), deleted_at timestamptz,
      CONSTRAINT customer_audit_snapshot_customer_fkey FOREIGN KEY(customer_id) REFERENCES crm.customer(customer_id) ON DELETE RESTRICT,
      CONSTRAINT customer_audit_snapshot_author_fkey FOREIGN KEY(created_by) REFERENCES auth."user"(user_id) ON DELETE RESTRICT
    );
    COMMENT ON TABLE crm.customer_audit_snapshot IS 'Encrypted before/after values for separately authorized, audited history disclosure.';
    COMMENT ON COLUMN crm.customer_audit_snapshot.customer_audit_snapshot_id IS 'Opaque snapshot reference recorded in the global audit event.';
    COMMENT ON COLUMN crm.customer_audit_snapshot.customer_id IS 'Owning customer; included in encryption associated data.';
    COMMENT ON COLUMN crm.customer_audit_snapshot.encrypted_changes IS 'AES-256-GCM before/after snapshot; never returned by normal activity reads.';
    COMMENT ON COLUMN crm.customer_audit_snapshot.created_by IS 'Trusted employee who executed the audited mutation.';
    COMMENT ON COLUMN crm.customer_audit_snapshot.created_at IS 'Server snapshot creation time.';
    COMMENT ON COLUMN crm.customer_audit_snapshot.deleted_at IS 'Soft-deletion time; normal reads exclude retained deleted rows.';
    CREATE INDEX idx_customer_audit_snapshot_owner ON crm.customer_audit_snapshot(customer_id) WHERE deleted_at IS NULL;
    REVOKE ALL ON crm.customer_audit_snapshot FROM PUBLIC, flcapital_runtime;
    GRANT SELECT,INSERT ON crm.customer_audit_snapshot TO flcapital_runtime;
    GRANT UPDATE(deleted_at) ON crm.customer_audit_snapshot TO flcapital_runtime;`);
  }
  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE crm.customer_audit_snapshot');
    await queryRunner.query(
      'DROP INDEX crm.uq_customer_wallet_active; ALTER TABLE crm.customer_wallet ADD CONSTRAINT customer_wallet_customer_id_network_canonical_address_key UNIQUE(customer_id,network,canonical_address)',
    );
  }
}
