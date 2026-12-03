import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddBeorgKycChecks1796083200000 implements MigrationInterface {
  name = 'AddBeorgKycChecks1796083200000';
  async up(runner: QueryRunner): Promise<void> {
    await runner.query(`CREATE TYPE crm.customer_kyc_state AS ENUM ('queued','submitting','processing','completed','failed','uncertain');
COMMENT ON TYPE crm.customer_kyc_state IS 'Provider processing lifecycle; not the final customer KYC decision.';
CREATE TABLE crm.customer_kyc_check (
 customer_kyc_check_id uuid PRIMARY KEY DEFAULT uuidv7(),
 customer_id integer NOT NULL REFERENCES crm.customer(customer_id) ON DELETE RESTRICT,
 customer_person_id integer NOT NULL,
 customer_identity_document_id integer NOT NULL,
 document_file_id uuid NOT NULL,
 customer_version integer NOT NULL CHECK (customer_version>0),
 person_version integer NOT NULL CHECK (person_version>0),
 state crm.customer_kyc_state NOT NULL DEFAULT 'queued',
 provider_document_id varchar(100),
 encrypted_snapshot text NOT NULL CHECK (length(encrypted_snapshot) BETWEEN 1 AND 65536),
 encrypted_report text CHECK (length(encrypted_report) BETWEEN 1 AND 65536),
 summary jsonb CHECK (jsonb_typeof(summary)='object' AND octet_length(summary::text)<=8192),
 failure_code varchar(64),
 created_by integer NOT NULL REFERENCES auth."user"(user_id) ON DELETE RESTRICT,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 next_attempt_at timestamptz NOT NULL DEFAULT now(), last_attempt_at timestamptz,
 lease_until timestamptz, completed_at timestamptz, deleted_at timestamptz,
 FOREIGN KEY (customer_id,customer_person_id) REFERENCES crm.customer_person(customer_id,customer_person_id) ON DELETE RESTRICT,
 FOREIGN KEY (customer_id,customer_person_id,customer_identity_document_id) REFERENCES crm.customer_identity_document(customer_id,customer_person_id,customer_identity_document_id) ON DELETE RESTRICT,
 FOREIGN KEY (customer_id,customer_person_id,document_file_id) REFERENCES crm.document_file(customer_id,customer_person_id,document_file_id) ON DELETE RESTRICT,
 CHECK (state <> 'processing' OR provider_document_id IS NOT NULL),
 CHECK ((state='completed') = (encrypted_report IS NOT NULL AND summary IS NOT NULL)),
 CHECK ((state IN ('completed','failed')) = (completed_at IS NOT NULL))
);
COMMENT ON TABLE crm.customer_kyc_check IS 'Version-bound Beorg reports; a provider report never decides final customer KYC.';
CREATE UNIQUE INDEX uq_customer_kyc_active ON crm.customer_kyc_check(customer_id,customer_person_id) WHERE deleted_at IS NULL AND state IN ('queued','submitting','processing','uncertain');
CREATE INDEX idx_customer_kyc_due ON crm.customer_kyc_check(next_attempt_at,customer_kyc_check_id) WHERE deleted_at IS NULL AND state IN ('queued','submitting','processing');
CREATE INDEX idx_customer_kyc_timeline ON crm.customer_kyc_check(customer_id,created_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX idx_customer_kyc_pacing ON crm.customer_kyc_check(last_attempt_at DESC) WHERE deleted_at IS NULL;
CREATE FUNCTION crm.guard_customer_kyc_check() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 IF OLD.state IN ('completed','failed') AND
  (to_jsonb(NEW)-'deleted_at'-'updated_at') IS DISTINCT FROM (to_jsonb(OLD)-'deleted_at'-'updated_at') THEN
  RAISE EXCEPTION 'Completed KYC evidence is immutable';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER customer_kyc_immutable BEFORE UPDATE ON crm.customer_kyc_check FOR EACH ROW EXECUTE FUNCTION crm.guard_customer_kyc_check();
REVOKE ALL ON crm.customer_kyc_check FROM PUBLIC,flcapital_runtime;
GRANT SELECT,INSERT ON crm.customer_kyc_check TO flcapital_runtime;
GRANT UPDATE(state,provider_document_id,encrypted_report,summary,failure_code,next_attempt_at,last_attempt_at,lease_until,completed_at,updated_at,deleted_at) ON crm.customer_kyc_check TO flcapital_runtime;
GRANT USAGE ON TYPE crm.customer_kyc_state TO flcapital_runtime;`);
    const comments: Record<string, string> = {
      customer_kyc_check_id:
        'Opaque id and encryption binding of this provider attempt.',
      customer_id: 'Owning customer.',
      customer_person_id: 'Individual or company representative being checked.',
      customer_identity_document_id:
        'Immutable identity revision used by this attempt.',
      document_file_id: 'Original passport scan belonging to the same person.',
      customer_version: 'Customer version captured at request time.',
      person_version: 'Person version captured at request time.',
      state: 'Provider processing state, independent of final KYC decision.',
      provider_document_id: 'Beorg document id; no credential or external URL.',
      encrypted_snapshot:
        'Encrypted input fields; AES-GCM AAD binds them to this attempt.',
      encrypted_report:
        'Encrypted allowlisted recognition and comparison values.',
      summary: 'Safe check statuses and field names only; no personal values.',
      failure_code: 'Safe internal failure code; never a provider message.',
      created_by: 'Administrator who requested this attempt.',
      created_at: 'Server creation time.',
      updated_at: 'Last processing state update.',
      next_attempt_at: 'Earliest next claim time.',
      last_attempt_at:
        'Global provider request pacing uses this database timestamp.',
      lease_until:
        'Worker lease expiry; unknown submission outcomes are never resubmitted automatically.',
      completed_at: 'Final completion or failure time.',
      deleted_at: 'Soft-deletion time; rows and evidence are retained.',
    };
    for (const [column, comment] of Object.entries(comments))
      await runner.query(
        `COMMENT ON COLUMN crm.customer_kyc_check.${column} IS '${comment}'`,
      );
  }
  async down(runner: QueryRunner): Promise<void> {
    await runner.query(
      'DROP TABLE crm.customer_kyc_check; DROP FUNCTION crm.guard_customer_kyc_check(); DROP TYPE crm.customer_kyc_state;',
    );
  }
}
