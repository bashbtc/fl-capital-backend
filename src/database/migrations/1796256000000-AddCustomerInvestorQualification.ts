import type { MigrationInterface, QueryRunner } from 'typeorm';
export class AddCustomerInvestorQualification1796256000000 implements MigrationInterface {
  name = 'AddCustomerInvestorQualification1796256000000';
  async up(runner: QueryRunner): Promise<void> {
    await runner.query(`CREATE TYPE crm.customer_investor_test_state AS ENUM ('draft', 'completed', 'cancelled');
CREATE TYPE crm.customer_investor_document_kind AS ENUM ('testing_application', 'questionnaire', 'testing_decision', 'risk_notice', 'qualification_notice', 'annual_notice', 'testing_result_notice');
CREATE TYPE crm.customer_investor_attachment_role AS ENUM ('package', 'application', 'questionnaire', 'decision', 'notification', 'evidence');
CREATE TABLE crm.customer_investor_test (
 customer_investor_test_id uuid PRIMARY KEY DEFAULT uuidv7(),
 customer_id integer NOT NULL,
 customer_person_id integer NOT NULL,
 customer_identity_document_id integer NOT NULL,
 attempt_number integer NOT NULL,
 creation_request_id uuid NOT NULL,
 creation_request_hash varchar(64) NOT NULL,
 completion_request_id uuid,
 completion_request_hash varchar(64),
 state crm.customer_investor_test_state NOT NULL DEFAULT 'draft',
 questionnaire_version varchar(80) NOT NULL,
 questionnaire_hash varchar(64) NOT NULL,
 encrypted_snapshot text NOT NULL,
 decision_is_qualified boolean,
 qualified_on date,
 decided_by integer,
 decided_at timestamptz,
 version integer NOT NULL DEFAULT 1,
 created_by integer NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 deleted_at timestamptz
);
COMMENT ON TABLE crm.customer_investor_test IS 'Persistent investor workflow records; manual decisions and immutable evidence.';
COMMENT ON COLUMN crm.customer_investor_test.customer_investor_test_id IS 'Opaque id of this investor record.';
COMMENT ON COLUMN crm.customer_investor_test.customer_id IS 'Owning customer.';
COMMENT ON COLUMN crm.customer_investor_test.customer_person_id IS 'Individual customer persona.';
COMMENT ON COLUMN crm.customer_investor_test.customer_identity_document_id IS 'Identity revision captured at creation.';
COMMENT ON COLUMN crm.customer_investor_test.attempt_number IS 'Sequential number reserved under the customer lock.';
COMMENT ON COLUMN crm.customer_investor_test.creation_request_id IS 'Idempotency key for creating this attempt.';
COMMENT ON COLUMN crm.customer_investor_test.creation_request_hash IS 'Hash of the normalized creation request.';
COMMENT ON COLUMN crm.customer_investor_test.completion_request_id IS 'Idempotency key for the completion command.';
COMMENT ON COLUMN crm.customer_investor_test.completion_request_hash IS 'Hash of the completion command.';
COMMENT ON COLUMN crm.customer_investor_test.state IS 'Draft, completed manual decision or cancelled attempt.';
COMMENT ON COLUMN crm.customer_investor_test.questionnaire_version IS 'Immutable question catalogue version.';
COMMENT ON COLUMN crm.customer_investor_test.questionnaire_hash IS 'Hash of the source question catalogue.';
COMMENT ON COLUMN crm.customer_investor_test.encrypted_snapshot IS 'Encrypted fields and eight actual questions; AAD binds customer and attempt.';
COMMENT ON COLUMN crm.customer_investor_test.decision_is_qualified IS 'Manual checkbox value; not an automatically scored test.';
COMMENT ON COLUMN crm.customer_investor_test.qualified_on IS 'Business date selected when assigning qualified status.';
COMMENT ON COLUMN crm.customer_investor_test.decided_by IS 'Administrator who saved the decision.';
COMMENT ON COLUMN crm.customer_investor_test.decided_at IS 'Trusted server time of the manual decision.';
COMMENT ON COLUMN crm.customer_investor_test.version IS 'Optimistic concurrency version.';
COMMENT ON COLUMN crm.customer_investor_test.created_by IS 'Authenticated administrator who created this record.';
COMMENT ON COLUMN crm.customer_investor_test.created_at IS 'Server creation time.';
COMMENT ON COLUMN crm.customer_investor_test.updated_at IS 'Last lifecycle update time.';
COMMENT ON COLUMN crm.customer_investor_test.deleted_at IS 'Soft deletion; excluded from normal reads.';
CREATE TABLE crm.customer_investor_document (
 customer_investor_document_id uuid PRIMARY KEY DEFAULT uuidv7(),
 customer_id integer NOT NULL,
 customer_person_id integer NOT NULL,
 customer_investor_test_id uuid NOT NULL,
 kind crm.customer_investor_document_kind NOT NULL,
 document_number varchar(120) NOT NULL,
 template_version varchar(80) NOT NULL,
 template_hash varchar(64) NOT NULL,
 payload_version integer NOT NULL DEFAULT 1,
 encrypted_payload text NOT NULL,
 content_sha256 varchar(64) NOT NULL,
 created_by integer NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 deleted_at timestamptz
);
COMMENT ON TABLE crm.customer_investor_document IS 'Persistent investor workflow records; manual decisions and immutable evidence.';
COMMENT ON COLUMN crm.customer_investor_document.customer_investor_document_id IS 'Opaque id of this investor record.';
COMMENT ON COLUMN crm.customer_investor_document.customer_id IS 'Owning customer.';
COMMENT ON COLUMN crm.customer_investor_document.customer_person_id IS 'Individual customer persona.';
COMMENT ON COLUMN crm.customer_investor_document.customer_investor_test_id IS 'Attempt owning this immutable print artifact.';
COMMENT ON COLUMN crm.customer_investor_document.kind IS 'Printed form type.';
COMMENT ON COLUMN crm.customer_investor_document.document_number IS 'Stable business document reference.';
COMMENT ON COLUMN crm.customer_investor_document.template_version IS 'Version of the source form.';
COMMENT ON COLUMN crm.customer_investor_document.template_hash IS 'Hash of the source form collection.';
COMMENT ON COLUMN crm.customer_investor_document.payload_version IS 'Encrypted payload schema version.';
COMMENT ON COLUMN crm.customer_investor_document.encrypted_payload IS 'Encrypted rendered HTML and template inputs; never returned in lists.';
COMMENT ON COLUMN crm.customer_investor_document.content_sha256 IS 'Hash of the original rendered HTML.';
COMMENT ON COLUMN crm.customer_investor_document.created_by IS 'Authenticated administrator who created this record.';
COMMENT ON COLUMN crm.customer_investor_document.created_at IS 'Server creation time.';
COMMENT ON COLUMN crm.customer_investor_document.updated_at IS 'Last lifecycle update time.';
COMMENT ON COLUMN crm.customer_investor_document.deleted_at IS 'Soft deletion; excluded from normal reads.';
CREATE TABLE crm.customer_investor_attachment (
 customer_investor_attachment_id uuid PRIMARY KEY DEFAULT uuidv7(),
 customer_id integer NOT NULL,
 customer_person_id integer NOT NULL,
 customer_investor_test_id uuid NOT NULL,
 document_file_id uuid NOT NULL,
 role crm.customer_investor_attachment_role NOT NULL,
 customer_investor_document_id uuid,
 created_by integer NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 deleted_at timestamptz
);
COMMENT ON TABLE crm.customer_investor_attachment IS 'Persistent investor workflow records; manual decisions and immutable evidence.';
COMMENT ON COLUMN crm.customer_investor_attachment.customer_investor_attachment_id IS 'Opaque id of this investor record.';
COMMENT ON COLUMN crm.customer_investor_attachment.customer_id IS 'Owning customer.';
COMMENT ON COLUMN crm.customer_investor_attachment.customer_person_id IS 'Individual customer persona.';
COMMENT ON COLUMN crm.customer_investor_attachment.customer_investor_test_id IS 'Attempt owning this evidence link.';
COMMENT ON COLUMN crm.customer_investor_attachment.document_file_id IS 'Private original file; bytes remain in document storage.';
COMMENT ON COLUMN crm.customer_investor_attachment.role IS 'Role of the scan, including one combined package.';
COMMENT ON COLUMN crm.customer_investor_attachment.customer_investor_document_id IS 'Optional exact printed artifact signed by the customer.';
COMMENT ON COLUMN crm.customer_investor_attachment.created_by IS 'Authenticated administrator who created this record.';
COMMENT ON COLUMN crm.customer_investor_attachment.created_at IS 'Server creation time.';
COMMENT ON COLUMN crm.customer_investor_attachment.updated_at IS 'Last lifecycle update time.';
COMMENT ON COLUMN crm.customer_investor_attachment.deleted_at IS 'Soft deletion; excluded from normal reads.';
ALTER TABLE crm.customer
 ADD COLUMN investor_is_qualified boolean DEFAULT false,
 ADD COLUMN investor_qualified_on date,
 ADD COLUMN investor_assigned_by integer REFERENCES auth."user"(user_id) ON DELETE RESTRICT,
 ADD COLUMN investor_assigned_at timestamptz,
 ADD COLUMN investor_source_attempt_id uuid,
 ADD COLUMN investor_next_attempt_number integer NOT NULL DEFAULT 1 CHECK (investor_next_attempt_number>0),
 ADD COLUMN investor_version integer NOT NULL DEFAULT 1 CHECK (investor_version>0);
UPDATE crm.customer SET investor_is_qualified=NULL WHERE customer_type='company';
-- Run the existing deferred customer/person invariant before further ALTER TABLE.
-- On populated databases PostgreSQL rejects DDL while these trigger events are queued.
SET CONSTRAINTS crm.trg_customer_person_card IMMEDIATE;
SET CONSTRAINTS crm.trg_customer_person_card DEFERRED;
ALTER TABLE crm.customer ADD CONSTRAINT customer_investor_applicability_check CHECK (
 (customer_type IN ('individual','self_employed','entrepreneur') AND investor_is_qualified IS NOT NULL)
 OR (customer_type='company' AND investor_is_qualified IS NULL AND investor_qualified_on IS NULL AND investor_assigned_by IS NULL AND investor_assigned_at IS NULL AND investor_source_attempt_id IS NULL));
ALTER TABLE crm.customer ADD CONSTRAINT customer_investor_date_check CHECK (investor_qualified_on IS NULL OR investor_is_qualified IS TRUE);
ALTER TABLE crm.customer ADD CONSTRAINT customer_investor_assignment_check CHECK (
 (investor_assigned_by IS NULL AND investor_assigned_at IS NULL AND investor_source_attempt_id IS NULL)
 OR (investor_assigned_by IS NOT NULL AND investor_assigned_at IS NOT NULL AND investor_source_attempt_id IS NOT NULL));
ALTER TABLE crm.customer ADD CONSTRAINT customer_investor_qualified_check CHECK (investor_is_qualified IS NOT TRUE OR (investor_qualified_on IS NOT NULL AND investor_assigned_by IS NOT NULL AND investor_assigned_at IS NOT NULL AND investor_source_attempt_id IS NOT NULL));
ALTER TABLE crm.customer_investor_test
 ADD FOREIGN KEY (customer_id,customer_person_id) REFERENCES crm.customer_person(customer_id,customer_person_id) ON DELETE RESTRICT,
 ADD FOREIGN KEY (customer_id,customer_person_id,customer_identity_document_id) REFERENCES crm.customer_identity_document(customer_id,customer_person_id,customer_identity_document_id) ON DELETE RESTRICT,
 ADD FOREIGN KEY (created_by) REFERENCES auth."user"(user_id) ON DELETE RESTRICT,
 ADD FOREIGN KEY (decided_by) REFERENCES auth."user"(user_id) ON DELETE RESTRICT,
 ADD CONSTRAINT uq_investor_test_owner UNIQUE (customer_id,customer_person_id,customer_investor_test_id),
 ADD CONSTRAINT uq_investor_test_customer UNIQUE (customer_id,customer_investor_test_id),
 ADD CONSTRAINT uq_investor_attempt_number UNIQUE (customer_id,attempt_number),
 ADD CONSTRAINT uq_investor_creation_request UNIQUE (customer_id,creation_request_id),
 ADD CHECK (attempt_number>0 AND version>0),
 ADD CHECK (length(encrypted_snapshot) BETWEEN 1 AND 262144),
 ADD CHECK ((state='completed')=(decision_is_qualified IS NOT NULL AND decided_by IS NOT NULL AND decided_at IS NOT NULL AND completion_request_id IS NOT NULL AND completion_request_hash IS NOT NULL)),
 ADD CHECK (state='completed' OR (decision_is_qualified IS NULL AND decided_by IS NULL AND decided_at IS NULL AND qualified_on IS NULL AND completion_request_id IS NULL AND completion_request_hash IS NULL)),
 ADD CHECK ((decision_is_qualified IS TRUE)=(qualified_on IS NOT NULL));
ALTER TABLE crm.customer ADD CONSTRAINT customer_investor_source_attempt_fkey FOREIGN KEY (customer_id,investor_source_attempt_id) REFERENCES crm.customer_investor_test(customer_id,customer_investor_test_id) ON DELETE RESTRICT;
ALTER TABLE crm.customer_investor_document
 ADD FOREIGN KEY (customer_id,customer_person_id,customer_investor_test_id) REFERENCES crm.customer_investor_test(customer_id,customer_person_id,customer_investor_test_id) ON DELETE RESTRICT,
 ADD FOREIGN KEY (created_by) REFERENCES auth."user"(user_id) ON DELETE RESTRICT,
 ADD CONSTRAINT uq_investor_document_owner UNIQUE (customer_id,customer_person_id,customer_investor_test_id,customer_investor_document_id),
 ADD CONSTRAINT uq_investor_document_kind UNIQUE (customer_investor_test_id,kind),
 ADD CHECK (length(encrypted_payload) BETWEEN 1 AND 1048576 AND payload_version=1),
 ADD CHECK (content_sha256 ~ '^[0-9a-f]{64}$');
ALTER TABLE crm.customer_investor_attachment
 ADD FOREIGN KEY (customer_id,customer_person_id,customer_investor_test_id) REFERENCES crm.customer_investor_test(customer_id,customer_person_id,customer_investor_test_id) ON DELETE RESTRICT,
 ADD FOREIGN KEY (customer_id,customer_person_id,document_file_id) REFERENCES crm.document_file(customer_id,customer_person_id,document_file_id) ON DELETE RESTRICT,
 ADD FOREIGN KEY (customer_id,customer_person_id,customer_investor_test_id,customer_investor_document_id) REFERENCES crm.customer_investor_document(customer_id,customer_person_id,customer_investor_test_id,customer_investor_document_id) ON DELETE RESTRICT,
 ADD FOREIGN KEY (created_by) REFERENCES auth."user"(user_id) ON DELETE RESTRICT;
CREATE UNIQUE INDEX uq_investor_attachment_active ON crm.customer_investor_attachment(customer_investor_test_id,document_file_id,role) WHERE deleted_at IS NULL;
CREATE INDEX idx_investor_test_timeline ON crm.customer_investor_test(customer_id,created_at DESC,customer_investor_test_id DESC) WHERE deleted_at IS NULL;
CREATE INDEX idx_investor_document_timeline ON crm.customer_investor_document(customer_id,customer_investor_test_id,created_at) WHERE deleted_at IS NULL;
CREATE INDEX idx_investor_attachment_timeline ON crm.customer_investor_attachment(customer_id,customer_investor_test_id,created_at) WHERE deleted_at IS NULL;
CREATE FUNCTION crm.guard_investor_evidence() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 IF TG_TABLE_NAME='customer_investor_test' THEN
  IF (NEW.customer_id,NEW.customer_person_id,NEW.customer_identity_document_id,NEW.attempt_number,NEW.creation_request_id,NEW.creation_request_hash,NEW.encrypted_snapshot,NEW.questionnaire_version,NEW.questionnaire_hash,NEW.created_by,NEW.created_at) IS DISTINCT FROM (OLD.customer_id,OLD.customer_person_id,OLD.customer_identity_document_id,OLD.attempt_number,OLD.creation_request_id,OLD.creation_request_hash,OLD.encrypted_snapshot,OLD.questionnaire_version,OLD.questionnaire_hash,OLD.created_by,OLD.created_at) THEN RAISE EXCEPTION 'Investor attempt inputs are immutable'; END IF;
  IF OLD.state='draft' THEN RETURN NEW; END IF;
 END IF;
 IF (to_jsonb(NEW)-'deleted_at'-'updated_at') IS DISTINCT FROM (to_jsonb(OLD)-'deleted_at'-'updated_at') THEN RAISE EXCEPTION 'Investor evidence is immutable'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER investor_test_immutable BEFORE UPDATE ON crm.customer_investor_test FOR EACH ROW EXECUTE FUNCTION crm.guard_investor_evidence();
CREATE TRIGGER investor_document_immutable BEFORE UPDATE ON crm.customer_investor_document FOR EACH ROW EXECUTE FUNCTION crm.guard_investor_evidence();
CREATE TRIGGER investor_attachment_immutable BEFORE UPDATE ON crm.customer_investor_attachment FOR EACH ROW EXECUTE FUNCTION crm.guard_investor_evidence();
REVOKE ALL ON crm.customer_investor_test,crm.customer_investor_document,crm.customer_investor_attachment FROM PUBLIC,flcapital_runtime;
GRANT SELECT,INSERT ON crm.customer_investor_test,crm.customer_investor_document,crm.customer_investor_attachment TO flcapital_runtime;
GRANT UPDATE(state,decision_is_qualified,qualified_on,decided_by,decided_at,completion_request_id,completion_request_hash,version,updated_at,deleted_at) ON crm.customer_investor_test TO flcapital_runtime;
GRANT UPDATE(updated_at,deleted_at) ON crm.customer_investor_document,crm.customer_investor_attachment TO flcapital_runtime;
GRANT USAGE ON TYPE crm.customer_investor_test_state,crm.customer_investor_document_kind,crm.customer_investor_attachment_role TO flcapital_runtime;
GRANT UPDATE(investor_is_qualified,investor_qualified_on,investor_assigned_by,investor_assigned_at,investor_source_attempt_id,investor_next_attempt_number,investor_version) ON crm.customer TO flcapital_runtime;
COMMENT ON COLUMN crm.customer.investor_is_qualified IS 'Manual qualification; NULL means not applicable to company customers.';
COMMENT ON COLUMN crm.customer.investor_qualified_on IS 'Business date of the current qualification.';
COMMENT ON COLUMN crm.customer.investor_assigned_by IS 'Trusted administrator who last assigned the investor status.';
COMMENT ON COLUMN crm.customer.investor_assigned_at IS 'Actual server time of the latest manual assignment.';
COMMENT ON COLUMN crm.customer.investor_source_attempt_id IS 'Evidence attempt belonging to this customer.';
COMMENT ON COLUMN crm.customer.investor_next_attempt_number IS 'Next permanent attempt number reserved under the customer lock.';
COMMENT ON COLUMN crm.customer.investor_version IS 'Investor concurrency version; independent of the identity and KYC version.';
COMMENT ON TYPE crm.customer_investor_test_state IS 'Closed investor workflow category; actions remain code-owned audit strings.';
COMMENT ON TYPE crm.customer_investor_document_kind IS 'Closed investor workflow category; actions remain code-owned audit strings.';
COMMENT ON TYPE crm.customer_investor_attachment_role IS 'Closed investor workflow category; actions remain code-owned audit strings.';
`);
  }
  async down(runner: QueryRunner): Promise<void> {
    await runner.query(
      `ALTER TABLE crm.customer DROP CONSTRAINT customer_investor_source_attempt_fkey; DROP TABLE crm.customer_investor_attachment,crm.customer_investor_document,crm.customer_investor_test; DROP FUNCTION crm.guard_investor_evidence(); ALTER TABLE crm.customer DROP COLUMN investor_is_qualified,DROP COLUMN investor_qualified_on,DROP COLUMN investor_assigned_by,DROP COLUMN investor_assigned_at,DROP COLUMN investor_source_attempt_id,DROP COLUMN investor_next_attempt_number,DROP COLUMN investor_version; DROP TYPE crm.customer_investor_test_state,crm.customer_investor_document_kind,crm.customer_investor_attachment_role;`,
    );
  }
}
