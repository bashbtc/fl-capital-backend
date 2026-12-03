import type { MigrationInterface, QueryRunner } from 'typeorm';
export class AddCustomerFiles1795305602000 implements MigrationInterface {
  name = 'AddCustomerFiles1795305602000';
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE TYPE crm.document_kind AS ENUM ('consent', 'identity', 'charter', 'authority', 'other');
COMMENT ON TYPE crm.document_kind IS 'Document kind category.';
CREATE TYPE crm.document_state AS ENUM ('pending_scan', 'available', 'rejected');
COMMENT ON TYPE crm.document_state IS 'Document state category.';
CREATE TABLE crm.document_file (
document_file_id uuid PRIMARY KEY DEFAULT uuidv7(),
customer_id integer NOT NULL,
customer_person_id integer,
kind crm.document_kind NOT NULL,
original_name varchar(255) NOT NULL,
storage_key uuid NOT NULL,
mime_type varchar(100) NOT NULL,
size_bytes integer NOT NULL,
sha256 varchar(64) NOT NULL,
state crm.document_state NOT NULL DEFAULT 'pending_scan',
scan_message varchar(200),
created_by integer NOT NULL,
created_at timestamptz NOT NULL DEFAULT now(),
updated_at timestamptz NOT NULL DEFAULT now(),
deleted_at timestamptz,
FOREIGN KEY (customer_id) REFERENCES crm.customer(customer_id) ON DELETE RESTRICT,
CHECK (btrim(original_name) <> ''),
CHECK (btrim(mime_type) <> ''),
CHECK (btrim(sha256) <> ''),
FOREIGN KEY (created_by) REFERENCES auth."user"(user_id) ON DELETE RESTRICT,
FOREIGN KEY (customer_id,customer_person_id) REFERENCES crm.customer_person(customer_id,customer_person_id) ON DELETE RESTRICT
);
COMMENT ON TABLE crm.document_file IS 'Private original document objects and verification lifecycle metadata.';
COMMENT ON COLUMN crm.document_file.document_file_id IS 'Document file id.';
COMMENT ON COLUMN crm.document_file.customer_id IS 'Customer id.';
COMMENT ON COLUMN crm.document_file.customer_person_id IS 'Customer person id.';
COMMENT ON COLUMN crm.document_file.kind IS 'Kind.';
COMMENT ON COLUMN crm.document_file.original_name IS 'Original name.';
COMMENT ON COLUMN crm.document_file.storage_key IS 'Storage key.';
COMMENT ON COLUMN crm.document_file.mime_type IS 'Mime type.';
COMMENT ON COLUMN crm.document_file.size_bytes IS 'Size bytes.';
COMMENT ON COLUMN crm.document_file.sha256 IS 'Sha256.';
COMMENT ON COLUMN crm.document_file.state IS 'State.';
COMMENT ON COLUMN crm.document_file.scan_message IS 'Scan message.';
COMMENT ON COLUMN crm.document_file.created_by IS 'Authenticated employee who created this record.';
COMMENT ON COLUMN crm.document_file.created_at IS 'Server creation time.';
COMMENT ON COLUMN crm.document_file.updated_at IS 'Last lifecycle update time.';
COMMENT ON COLUMN crm.document_file.deleted_at IS 'Soft-deletion time; retained rows are excluded from normal reads.';
ALTER TABLE crm.document_file ADD UNIQUE(storage_key), ADD UNIQUE(customer_id,customer_person_id,document_file_id), ADD CHECK(size_bytes>0 AND size_bytes<=15728640), ADD CHECK(sha256 ~ '^[0-9a-f]{64}$'), ADD CHECK(kind NOT IN ('consent','identity','authority') OR customer_person_id IS NOT NULL);
CREATE INDEX idx_document_file_timeline ON crm.document_file(customer_id,created_at DESC,document_file_id DESC) WHERE deleted_at IS NULL;
GRANT USAGE ON SCHEMA crm TO flcapital_runtime; REVOKE CREATE ON SCHEMA crm FROM PUBLIC,flcapital_runtime;
REVOKE ALL ON crm.document_file FROM flcapital_runtime; GRANT SELECT,INSERT ON crm.document_file TO flcapital_runtime;
GRANT UPDATE(state,scan_message,updated_at,deleted_at) ON crm.document_file TO flcapital_runtime;
GRANT USAGE ON TYPE crm.document_kind TO flcapital_runtime;
GRANT USAGE ON TYPE crm.document_state TO flcapital_runtime;
`);
  }
  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE crm.document_file;
DROP TYPE crm.document_state;
DROP TYPE crm.document_kind;`);
  }
}
