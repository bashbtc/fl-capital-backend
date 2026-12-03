import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddCompanyChecks1796342401000 implements MigrationInterface {
  name = 'AddCompanyChecks1796342401000';

  async up(runner: QueryRunner): Promise<void> {
    await runner.query(`
CREATE TYPE crm.company_check_method AS ENUM ('req', 'egrDetails', 'legalAnalytics', 'bankruptcyAnalytics');
COMMENT ON TYPE crm.company_check_method IS 'Closed category for company registry checks.';
CREATE TYPE crm.company_check_state AS ENUM ('queued', 'running', 'completed', 'partial', 'failed');
COMMENT ON TYPE crm.company_check_state IS 'Closed category for company registry checks.';
CREATE TYPE crm.company_request_state AS ENUM ('queued', 'running', 'succeeded', 'failed', 'skipped', 'interrupted');
COMMENT ON TYPE crm.company_request_state IS 'Closed category for company registry checks.';
CREATE TABLE crm.customer_company_check (
 customer_company_check_id serial PRIMARY KEY,
 customer_id integer NOT NULL,
 customer_version integer NOT NULL,
 created_by integer NOT NULL,
 request_id uuid NOT NULL,
 request_hash varchar(64) NOT NULL,
 policy_version integer NOT NULL,
 requested_methods crm.company_check_method[] NOT NULL,
 report_schema_version integer NOT NULL,
 state crm.company_check_state NOT NULL,
 encrypted_snapshot text NOT NULL,
 snapshot_hash varchar(64) NOT NULL,
 encrypted_report text,
 started_at timestamptz,
 deadline_at timestamptz,
 completed_at timestamptz,
 failure_code varchar(40),
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 deleted_at timestamptz,
 CONSTRAINT uq_company_check_request_id UNIQUE (customer_id, request_id),
 CONSTRAINT uq_company_check_customer_id UNIQUE (customer_id, customer_company_check_id),
 CONSTRAINT fk_company_check_customer FOREIGN KEY (customer_id) REFERENCES crm.customer (customer_id) ON DELETE RESTRICT,
 CONSTRAINT fk_company_check_actor FOREIGN KEY (created_by) REFERENCES auth."user" (user_id) ON DELETE RESTRICT,
 CONSTRAINT chk_company_check_positive_versions CHECK (customer_version > 0 AND policy_version > 0 AND report_schema_version > 0)
);
COMMENT ON TABLE crm.customer_company_check IS 'Versioned corporate registry checks and protected reports.';
COMMENT ON COLUMN crm.customer_company_check.customer_company_check_id IS 'Sequential integer identifier.';
COMMENT ON COLUMN crm.customer_company_check.customer_id IS 'Customer that owns the attempt.';
COMMENT ON COLUMN crm.customer_company_check.customer_version IS 'Version of the customer when the snapshot was taken.';
COMMENT ON COLUMN crm.customer_company_check.created_by IS 'Authenticated employee who requested the check.';
COMMENT ON COLUMN crm.customer_company_check.request_id IS 'Idempotency key supplied by the caller.';
COMMENT ON COLUMN crm.customer_company_check.request_hash IS 'Hash of the original normalized command.';
COMMENT ON COLUMN crm.customer_company_check.policy_version IS 'Version of the requested check policy.';
COMMENT ON COLUMN crm.customer_company_check.requested_methods IS 'The provider methods chosen when the check started.';
COMMENT ON COLUMN crm.customer_company_check.report_schema_version IS 'Version of the normalized encrypted report format.';
COMMENT ON COLUMN crm.customer_company_check.state IS 'Technical execution state, not a KYC decision.';
COMMENT ON COLUMN crm.customer_company_check.encrypted_snapshot IS 'Encrypted snapshot of the company identifiers and comparison fields.';
COMMENT ON COLUMN crm.customer_company_check.snapshot_hash IS 'SHA-256 of the canonical original snapshot.';
COMMENT ON COLUMN crm.customer_company_check.encrypted_report IS 'Encrypted normalized report accepted under the current lease.';
COMMENT ON COLUMN crm.customer_company_check.started_at IS 'First outbound request start; nullable while waiting for budget.';
COMMENT ON COLUMN crm.customer_company_check.deadline_at IS 'Maximum time to finish the check after the first request.';
COMMENT ON COLUMN crm.customer_company_check.completed_at IS 'Time the check reached a final execution state.';
COMMENT ON COLUMN crm.customer_company_check.failure_code IS 'Safe technical outcome when the check did not complete fully.';
COMMENT ON COLUMN crm.customer_company_check.created_at IS 'Time the record was created.';
COMMENT ON COLUMN crm.customer_company_check.updated_at IS 'Time of the last lifecycle change.';
COMMENT ON COLUMN crm.customer_company_check.deleted_at IS 'Soft-deletion marker.';
REVOKE ALL ON TABLE crm.customer_company_check FROM PUBLIC,flcapital_runtime;
GRANT SELECT, INSERT ON crm.customer_company_check TO flcapital_runtime;
DO $$ BEGIN EXECUTE format('GRANT USAGE ON SEQUENCE %s TO flcapital_runtime', pg_get_serial_sequence('crm.customer_company_check', 'customer_company_check_id')); END $$;
GRANT UPDATE(state,encrypted_report,started_at,deadline_at,completed_at,failure_code,updated_at,deleted_at) ON crm.customer_company_check TO flcapital_runtime;
CREATE TABLE crm.customer_company_check_request (
 customer_company_check_request_id serial PRIMARY KEY,
 customer_id integer NOT NULL,
 customer_company_check_id integer NOT NULL,
 method crm.company_check_method NOT NULL,
 request_number integer NOT NULL,
 retry_of_request_id integer,
 state crm.company_request_state NOT NULL,
 next_attempt_at timestamptz NOT NULL,
 lease_until timestamptz,
 lease_token uuid,
 started_at timestamptz,
 received_at timestamptz,
 outcome_recorded_at timestamptz,
 completed_at timestamptz,
 response_status integer,
 response_content_type varchar(20),
 failure_code varchar(40),
 truncated boolean NOT NULL DEFAULT false,
 encrypted_response text,
 response_hash varchar(64),
 accepted_for_report boolean NOT NULL DEFAULT false,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 deleted_at timestamptz,
 CONSTRAINT uq_company_request_method_attempt UNIQUE (customer_company_check_id, method, request_number),
 CONSTRAINT uq_company_request_scope UNIQUE (customer_company_check_id, method, customer_company_check_request_id),
 CONSTRAINT fk_company_request_check FOREIGN KEY (customer_id, customer_company_check_id) REFERENCES crm.customer_company_check (customer_id, customer_company_check_id) ON DELETE RESTRICT,
 CONSTRAINT fk_company_request_retry FOREIGN KEY (customer_company_check_id, method, retry_of_request_id) REFERENCES crm.customer_company_check_request (customer_company_check_id, method, customer_company_check_request_id) ON DELETE RESTRICT,
 CONSTRAINT chk_company_request_attempts CHECK (request_number BETWEEN 1 AND 3),
 CONSTRAINT chk_company_request_response_status CHECK (response_status BETWEEN 100 AND 599)
);
COMMENT ON TABLE crm.customer_company_check_request IS 'Durable provider work queue and immutable observations for outbound requests.';
COMMENT ON COLUMN crm.customer_company_check_request.customer_company_check_request_id IS 'Sequential integer identifier.';
COMMENT ON COLUMN crm.customer_company_check_request.customer_id IS 'Customer common to the check and its request.';
COMMENT ON COLUMN crm.customer_company_check_request.customer_company_check_id IS 'Attempt that owns this request.';
COMMENT ON COLUMN crm.customer_company_check_request.method IS 'Named provider method for this request.';
COMMENT ON COLUMN crm.customer_company_check_request.request_number IS 'Attempt number for this method within the check.';
COMMENT ON COLUMN crm.customer_company_check_request.retry_of_request_id IS 'Previous observation retried by this request.';
COMMENT ON COLUMN crm.customer_company_check_request.state IS 'Technical work and response state.';
COMMENT ON COLUMN crm.customer_company_check_request.next_attempt_at IS 'Earliest time this HTTP request may start.';
COMMENT ON COLUMN crm.customer_company_check_request.lease_until IS 'Expiry of the worker lease.';
COMMENT ON COLUMN crm.customer_company_check_request.lease_token IS 'Worker fencing token for this issued call.';
COMMENT ON COLUMN crm.customer_company_check_request.started_at IS 'Time the work was reserved for the outbound request.';
COMMENT ON COLUMN crm.customer_company_check_request.received_at IS 'Time an HTTP response was first observed.';
COMMENT ON COLUMN crm.customer_company_check_request.outcome_recorded_at IS 'Time the response or transport outcome was committed.';
COMMENT ON COLUMN crm.customer_company_check_request.completed_at IS 'Time the request stopped being active.';
COMMENT ON COLUMN crm.customer_company_check_request.response_status IS 'HTTP response status if one was observed.';
COMMENT ON COLUMN crm.customer_company_check_request.response_content_type IS 'Allowlisted response media type.';
COMMENT ON COLUMN crm.customer_company_check_request.failure_code IS 'Safe technical error code.';
COMMENT ON COLUMN crm.customer_company_check_request.truncated IS 'The response exceeded the decoded body bound.';
COMMENT ON COLUMN crm.customer_company_check_request.encrypted_response IS 'Authenticated encryption of the credential-scrubbed response body.';
COMMENT ON COLUMN crm.customer_company_check_request.response_hash IS 'SHA-256 of the stored scrubbed response.';
COMMENT ON COLUMN crm.customer_company_check_request.accepted_for_report IS 'This observed outcome was accepted by the active lease.';
COMMENT ON COLUMN crm.customer_company_check_request.created_at IS 'Time the record was created.';
COMMENT ON COLUMN crm.customer_company_check_request.updated_at IS 'Time of the last lifecycle change.';
COMMENT ON COLUMN crm.customer_company_check_request.deleted_at IS 'Soft-deletion marker.';
REVOKE ALL ON TABLE crm.customer_company_check_request FROM PUBLIC,flcapital_runtime;
GRANT SELECT, INSERT ON crm.customer_company_check_request TO flcapital_runtime;
DO $$ BEGIN EXECUTE format('GRANT USAGE ON SEQUENCE %s TO flcapital_runtime', pg_get_serial_sequence('crm.customer_company_check_request', 'customer_company_check_request_id')); END $$;
GRANT UPDATE(state,lease_until,lease_token,started_at,received_at,outcome_recorded_at,completed_at,response_status,response_content_type,failure_code,truncated,encrypted_response,response_hash,accepted_for_report,updated_at,deleted_at) ON crm.customer_company_check_request TO flcapital_runtime;
CREATE TABLE crm.company_check_provider_state (
 company_check_provider_state_id serial PRIMARY KEY,
 provider_code varchar(20) NOT NULL,
 next_request_at timestamptz,
 cooldown_until timestamptz,
 lease_until timestamptz,
 lease_token uuid,
 request_day date,
 reserved_request_count integer NOT NULL DEFAULT 0,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 deleted_at timestamptz,
 CONSTRAINT uq_company_check_provider_code UNIQUE (provider_code),
 CONSTRAINT chk_company_check_focus_only CHECK (provider_code = 'focus'),
 CONSTRAINT chk_company_check_nonnegative_count CHECK (reserved_request_count >= 0)
);
COMMENT ON TABLE crm.company_check_provider_state IS 'Global Focus rate limit, UTC budget and outbound lease.';
COMMENT ON COLUMN crm.company_check_provider_state.company_check_provider_state_id IS 'Sequential integer identifier.';
COMMENT ON COLUMN crm.company_check_provider_state.provider_code IS 'Code of the provider, not a credential.';
COMMENT ON COLUMN crm.company_check_provider_state.next_request_at IS 'Earliest time a new outbound request can be reserved.';
COMMENT ON COLUMN crm.company_check_provider_state.cooldown_until IS 'Global cooldown after provider throttling.';
COMMENT ON COLUMN crm.company_check_provider_state.lease_until IS 'Expiry of the single global provider lease.';
COMMENT ON COLUMN crm.company_check_provider_state.lease_token IS 'Token shared with the leased request to fence late outcomes.';
COMMENT ON COLUMN crm.company_check_provider_state.request_day IS 'UTC day of the current local request budget.';
COMMENT ON COLUMN crm.company_check_provider_state.reserved_request_count IS 'Number of requests reserved in the current UTC day.';
COMMENT ON COLUMN crm.company_check_provider_state.created_at IS 'Time the record was created.';
COMMENT ON COLUMN crm.company_check_provider_state.updated_at IS 'Time of the last lifecycle change.';
COMMENT ON COLUMN crm.company_check_provider_state.deleted_at IS 'Soft-deletion marker.';
REVOKE ALL ON TABLE crm.company_check_provider_state FROM PUBLIC,flcapital_runtime;
GRANT SELECT ON crm.company_check_provider_state TO flcapital_runtime;
GRANT UPDATE(next_request_at,cooldown_until,lease_until,lease_token,request_day,reserved_request_count,updated_at) ON crm.company_check_provider_state TO flcapital_runtime;
GRANT USAGE ON TYPE crm.company_check_state,crm.company_check_method,crm.company_request_state TO flcapital_runtime;
-- Name the inherited serial sequence as TypeORM expects once the identifier length is bounded.
DO $$ BEGIN EXECUTE format('ALTER SEQUENCE %s RENAME TO %I', pg_get_serial_sequence('crm.company_check_provider_state', 'company_check_provider_state_id'), 'company_check_provider_state_company_check_provider_state__seq'); END $$;
INSERT INTO crm.company_check_provider_state(provider_code) VALUES ('focus');
CREATE UNIQUE INDEX uq_active_company_check ON crm.customer_company_check(customer_id) WHERE deleted_at IS NULL AND state IN ('queued','running');
CREATE INDEX idx_company_check_customer_history ON crm.customer_company_check(customer_id,customer_company_check_id DESC) WHERE deleted_at IS NULL;
CREATE INDEX idx_company_request_ready ON crm.customer_company_check_request(next_attempt_at,customer_company_check_request_id) WHERE deleted_at IS NULL AND state='queued';
CREATE INDEX idx_company_request_history ON crm.customer_company_check_request(customer_company_check_id,customer_company_check_request_id DESC) WHERE deleted_at IS NULL;
ALTER TABLE crm.customer_review ADD COLUMN source_company_check_id integer,
 ADD CONSTRAINT fk_customer_review_company_check FOREIGN KEY (customer_id,source_company_check_id) REFERENCES crm.customer_company_check(customer_id,customer_company_check_id) ON DELETE RESTRICT,
 ADD CONSTRAINT chk_customer_review_company_check CHECK (source_company_check_id IS NULL OR (kind='kyc' AND customer_person_id IS NULL));
COMMENT ON COLUMN crm.customer_review.source_company_check_id IS 'Optional corporate registry report used as evidence in a manual KYC decision.';
CREATE FUNCTION crm.guard_company_check_observation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF OLD.outcome_recorded_at IS NOT NULL AND ROW(OLD.received_at,OLD.outcome_recorded_at,OLD.response_status,OLD.response_content_type,OLD.failure_code,OLD.truncated,OLD.encrypted_response,OLD.response_hash,OLD.accepted_for_report) IS DISTINCT FROM ROW(NEW.received_at,NEW.outcome_recorded_at,NEW.response_status,NEW.response_content_type,NEW.failure_code,NEW.truncated,NEW.encrypted_response,NEW.response_hash,NEW.accepted_for_report)
 THEN RAISE EXCEPTION 'Company check request observation is immutable'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER company_check_observation_immutable BEFORE UPDATE ON crm.customer_company_check_request
 FOR EACH ROW EXECUTE FUNCTION crm.guard_company_check_observation();
CREATE FUNCTION crm.guard_company_check_completion() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF OLD.state IN ('completed','partial','failed')
 AND ROW(OLD.state, OLD.encrypted_report, OLD.started_at, OLD.completed_at, OLD.failure_code, OLD.deadline_at)
 IS DISTINCT FROM ROW(NEW.state, NEW.encrypted_report, NEW.started_at, NEW.completed_at, NEW.failure_code, NEW.deadline_at)
 THEN RAISE EXCEPTION 'Completed company check is immutable'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER company_check_completion_immutable BEFORE UPDATE ON crm.customer_company_check
 FOR EACH ROW EXECUTE FUNCTION crm.guard_company_check_completion();
`);
  }

  async down(runner: QueryRunner): Promise<void> {
    await runner.query(`
ALTER TABLE crm.customer_review DROP CONSTRAINT fk_customer_review_company_check, DROP CONSTRAINT chk_customer_review_company_check, DROP COLUMN source_company_check_id;
DROP TABLE crm.customer_company_check_request, crm.customer_company_check, crm.company_check_provider_state;
DROP FUNCTION crm.guard_company_check_observation(), crm.guard_company_check_completion();
DROP TYPE crm.company_check_method, crm.company_check_state, crm.company_request_state;
`);
  }
}
