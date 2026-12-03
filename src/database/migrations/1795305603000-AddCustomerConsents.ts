import type { MigrationInterface, QueryRunner } from 'typeorm';
export class AddCustomerConsents1795305603000 implements MigrationInterface {
  name = 'AddCustomerConsents1795305603000';
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE TYPE crm.customer_consent_state AS ENUM ('generated', 'signed_uploaded', 'revoked', 'superseded');
COMMENT ON TYPE crm.customer_consent_state IS 'Customer consent state category.';
CREATE TABLE crm.customer_consent (
customer_consent_id uuid PRIMARY KEY DEFAULT uuidv7(),
customer_id integer NOT NULL,
customer_person_id integer NOT NULL,
customer_identity_document_id integer NOT NULL,
template_version varchar(100) NOT NULL,
template_hash varchar(64) NOT NULL,
placeholder boolean NOT NULL DEFAULT true,
encrypted_snapshot text NOT NULL,
state crm.customer_consent_state NOT NULL DEFAULT 'generated',
signed_file_id uuid,
created_by integer NOT NULL,
created_at timestamptz NOT NULL DEFAULT now(),
updated_at timestamptz NOT NULL DEFAULT now(),
deleted_at timestamptz,
FOREIGN KEY (customer_id) REFERENCES crm.customer(customer_id) ON DELETE RESTRICT,
CHECK (btrim(template_version) <> ''),
CHECK (btrim(template_hash) <> ''),
FOREIGN KEY (created_by) REFERENCES auth."user"(user_id) ON DELETE RESTRICT,
FOREIGN KEY (customer_id,customer_person_id) REFERENCES crm.customer_person(customer_id,customer_person_id) ON DELETE RESTRICT,
FOREIGN KEY (customer_id,customer_person_id,customer_identity_document_id) REFERENCES crm.customer_identity_document(customer_id,customer_person_id,customer_identity_document_id) ON DELETE RESTRICT
);
COMMENT ON TABLE crm.customer_consent IS 'Versioned immutable consent snapshots; upload is not signature verification.';
COMMENT ON COLUMN crm.customer_consent.customer_consent_id IS 'Customer consent id.';
COMMENT ON COLUMN crm.customer_consent.customer_id IS 'Customer id.';
COMMENT ON COLUMN crm.customer_consent.customer_person_id IS 'Customer person id.';
COMMENT ON COLUMN crm.customer_consent.customer_identity_document_id IS 'Customer identity document id.';
COMMENT ON COLUMN crm.customer_consent.template_version IS 'Template version.';
COMMENT ON COLUMN crm.customer_consent.template_hash IS 'Template hash.';
COMMENT ON COLUMN crm.customer_consent.placeholder IS 'Placeholder.';
COMMENT ON COLUMN crm.customer_consent.encrypted_snapshot IS 'Encrypted snapshot.';
COMMENT ON COLUMN crm.customer_consent.state IS 'State.';
COMMENT ON COLUMN crm.customer_consent.signed_file_id IS 'Signed file id.';
COMMENT ON COLUMN crm.customer_consent.created_by IS 'Authenticated employee who created this record.';
COMMENT ON COLUMN crm.customer_consent.created_at IS 'Server creation time.';
COMMENT ON COLUMN crm.customer_consent.updated_at IS 'Last lifecycle update time.';
COMMENT ON COLUMN crm.customer_consent.deleted_at IS 'Soft-deletion time; retained rows are excluded from normal reads.';
ALTER TABLE crm.customer_consent ADD FOREIGN KEY(customer_id,customer_person_id,signed_file_id) REFERENCES crm.document_file(customer_id,customer_person_id,document_file_id) ON DELETE RESTRICT, ADD CHECK((state='signed_uploaded')=(signed_file_id IS NOT NULL));
CREATE INDEX idx_customer_consent_timeline ON crm.customer_consent(customer_id,created_at DESC,customer_consent_id DESC) WHERE deleted_at IS NULL;
GRANT USAGE ON SCHEMA crm TO flcapital_runtime; REVOKE CREATE ON SCHEMA crm FROM PUBLIC,flcapital_runtime;
REVOKE ALL ON crm.customer_consent FROM flcapital_runtime; GRANT SELECT,INSERT ON crm.customer_consent TO flcapital_runtime;
GRANT UPDATE(state,signed_file_id,updated_at,deleted_at) ON crm.customer_consent TO flcapital_runtime;
GRANT USAGE ON TYPE crm.customer_consent_state TO flcapital_runtime;
`);
  }
  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE crm.customer_consent;
DROP TYPE crm.customer_consent_state;`);
  }
}
