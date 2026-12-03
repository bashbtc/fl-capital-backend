import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddCustomerOwnership1796256001000 implements MigrationInterface {
  name = 'AddCustomerOwnership1796256001000';

  async up(runner: QueryRunner): Promise<void> {
    await runner.query(`
ALTER TYPE crm.document_kind ADD VALUE 'ownership';
ALTER TABLE crm.document_file
 ADD CONSTRAINT uq_document_file_customer_file UNIQUE (customer_id, document_file_id),
 ADD CONSTRAINT chk_document_file_ownership_scope CHECK (kind::text <> 'ownership' OR customer_person_id IS NULL);

CREATE TABLE crm.customer_ownership_revision (
 customer_ownership_revision_id uuid PRIMARY KEY,
 customer_id integer NOT NULL CONSTRAINT fk_customer_ownership_customer REFERENCES crm.customer(customer_id) ON DELETE RESTRICT,
 revision integer NOT NULL CONSTRAINT chk_customer_ownership_revision_number CHECK (revision > 0),
 format_version integer NOT NULL CONSTRAINT chk_customer_ownership_format_version CHECK (format_version > 0),
 encrypted_snapshot text NOT NULL,
 created_by integer NOT NULL CONSTRAINT fk_customer_ownership_author REFERENCES auth."user"(user_id) ON DELETE RESTRICT,
 created_at timestamptz NOT NULL DEFAULT now(),
 deleted_at timestamptz,
 CONSTRAINT uq_customer_ownership_revision UNIQUE (customer_id, revision)
);
COMMENT ON TABLE crm.customer_ownership_revision IS 'Immutable, encrypted ownership structures for company customers.';
COMMENT ON COLUMN crm.customer_ownership_revision.customer_ownership_revision_id IS 'Opaque revision ID used to bind encrypted content.';
COMMENT ON COLUMN crm.customer_ownership_revision.customer_id IS 'Company customer whose ownership structure is recorded.';
COMMENT ON COLUMN crm.customer_ownership_revision.revision IS 'Sequential revision number scoped to this customer.';
COMMENT ON COLUMN crm.customer_ownership_revision.format_version IS 'Plaintext snapshot schema version.';
COMMENT ON COLUMN crm.customer_ownership_revision.encrypted_snapshot IS 'Encrypted parties, relationships, beneficiary designations and evidence targets.';
COMMENT ON COLUMN crm.customer_ownership_revision.created_by IS 'Real authenticated employee who saved the revision.';
COMMENT ON COLUMN crm.customer_ownership_revision.created_at IS 'Server time when this revision was saved.';
COMMENT ON COLUMN crm.customer_ownership_revision.deleted_at IS 'Soft-deletion marker; this is not a revision state.';

CREATE TABLE crm.customer_ownership_evidence (
 customer_ownership_evidence_id uuid PRIMARY KEY DEFAULT uuidv7(),
 customer_id integer NOT NULL,
 revision integer NOT NULL,
 document_file_id uuid NOT NULL,
 deleted_at timestamptz,
 CONSTRAINT uq_customer_ownership_evidence UNIQUE (customer_id, revision, document_file_id),
 CONSTRAINT fk_customer_ownership_evidence_revision FOREIGN KEY (customer_id, revision) REFERENCES crm.customer_ownership_revision(customer_id, revision) ON DELETE RESTRICT,
 CONSTRAINT fk_customer_ownership_evidence_file FOREIGN KEY (customer_id, document_file_id) REFERENCES crm.document_file(customer_id, document_file_id) ON DELETE RESTRICT
);
COMMENT ON TABLE crm.customer_ownership_evidence IS 'Immutable links to the originals supporting one version of an ownership structure.';
COMMENT ON COLUMN crm.customer_ownership_evidence.customer_ownership_evidence_id IS 'Opaque ID of the revision-to-original link.';
COMMENT ON COLUMN crm.customer_ownership_evidence.customer_id IS 'Owning customer common to both the revision and the original.';
COMMENT ON COLUMN crm.customer_ownership_evidence.revision IS 'Number of the revision within its customer.';
COMMENT ON COLUMN crm.customer_ownership_evidence.document_file_id IS 'Exact original file linked to the revision.';
COMMENT ON COLUMN crm.customer_ownership_evidence.deleted_at IS 'Soft-deletion marker for the evidence link.';

REVOKE ALL ON crm.customer_ownership_revision, crm.customer_ownership_evidence FROM PUBLIC, flcapital_runtime;
GRANT SELECT, INSERT ON crm.customer_ownership_revision, crm.customer_ownership_evidence TO flcapital_runtime;
GRANT UPDATE(deleted_at) ON crm.customer_ownership_revision, crm.customer_ownership_evidence TO flcapital_runtime;
`);
  }

  async down(runner: QueryRunner): Promise<void> {
    await runner.query(`
-- Refuse a destructive rollback on a database that has started using the feature.
LOCK TABLE crm.customer_ownership_revision, crm.document_file IN ACCESS EXCLUSIVE MODE;
DO $$
BEGIN
 IF EXISTS (SELECT FROM crm.customer_ownership_revision)
   OR EXISTS (SELECT FROM crm.document_file WHERE kind::text = 'ownership') THEN
  RAISE EXCEPTION 'Cannot revert ownership migration while ownership records exist';
 END IF;
END $$;
DROP TABLE crm.customer_ownership_evidence, crm.customer_ownership_revision;
ALTER TABLE crm.document_file
 DROP CONSTRAINT uq_document_file_customer_file,
 DROP CONSTRAINT chk_document_file_ownership_scope,
 DROP CONSTRAINT document_file_check;
ALTER TYPE crm.document_kind RENAME TO document_kind_with_ownership;
CREATE TYPE crm.document_kind AS ENUM ('consent', 'identity', 'charter', 'authority', 'other');
COMMENT ON TYPE crm.document_kind IS 'Document kind category.';
ALTER TABLE crm.document_file
 ALTER COLUMN kind TYPE crm.document_kind USING kind::text::crm.document_kind,
 ADD CONSTRAINT document_file_check CHECK (kind NOT IN ('consent','identity','authority') OR customer_person_id IS NOT NULL);
DROP TYPE crm.document_kind_with_ownership;
GRANT USAGE ON TYPE crm.document_kind TO flcapital_runtime;
`);
  }
}
