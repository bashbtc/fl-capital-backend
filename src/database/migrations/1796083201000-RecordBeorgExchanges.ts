import type { MigrationInterface, QueryRunner } from 'typeorm';

export class RecordBeorgExchanges1796083201000 implements MigrationInterface {
  name = 'RecordBeorgExchanges1796083201000';
  async up(runner: QueryRunner): Promise<void> {
    await runner.query(`CREATE TYPE crm.beorg_operation AS ENUM ('submit','result');
COMMENT ON TYPE crm.beorg_operation IS 'Beorg request operation for the immutable response journal.';
CREATE TABLE crm.customer_kyc_exchange (
 customer_kyc_exchange_id uuid PRIMARY KEY DEFAULT uuidv7(),
 customer_kyc_check_id uuid NOT NULL REFERENCES crm.customer_kyc_check(customer_kyc_check_id) ON DELETE RESTRICT,
 operation crm.beorg_operation NOT NULL,
 response_status integer CHECK (response_status BETWEEN 100 AND 599),
 error_code varchar(64),
 encrypted_response text NOT NULL CHECK (length(encrypted_response) BETWEEN 1 AND 16777216),
 truncated boolean NOT NULL DEFAULT false,
 received_at timestamptz NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 deleted_at timestamptz
);
COMMENT ON TABLE crm.customer_kyc_exchange IS 'Append-only encrypted provider responses for every KYC submission and poll.';
CREATE INDEX idx_customer_kyc_exchange_history ON crm.customer_kyc_exchange(customer_kyc_check_id,created_at DESC,customer_kyc_exchange_id DESC) WHERE deleted_at IS NULL;
REVOKE ALL ON crm.customer_kyc_exchange FROM PUBLIC,flcapital_runtime;
GRANT SELECT,INSERT ON crm.customer_kyc_exchange TO flcapital_runtime;
GRANT UPDATE(deleted_at) ON crm.customer_kyc_exchange TO flcapital_runtime;
GRANT USAGE ON TYPE crm.beorg_operation TO flcapital_runtime;`);
    const comments: Record<string, string> = {
      customer_kyc_exchange_id:
        'Opaque response id used for access audit and encryption binding.',
      customer_kyc_check_id:
        'Owning provider attempt; scopes access through its customer.',
      operation: 'Submission or result request.',
      response_status:
        'Provider HTTP status, null when no response was received.',
      error_code: 'Safe adapter failure code; no provider message.',
      encrypted_response:
        'Full bounded provider exchange encrypted with an attempt-specific AAD; credentials redacted.',
      truncated: 'Response exceeded the safety limit or was interrupted.',
      received_at:
        'Local timestamp when the response or transport failure was recorded.',
      created_at: 'Server journal insertion time.',
      deleted_at: 'Soft-deletion time; original responses are retained.',
    };
    for (const [column, comment] of Object.entries(comments))
      await runner.query(
        `COMMENT ON COLUMN crm.customer_kyc_exchange.${column} IS '${comment}'`,
      );
  }
  async down(runner: QueryRunner): Promise<void> {
    await runner.query(
      'DROP TABLE crm.customer_kyc_exchange; DROP TYPE crm.beorg_operation;',
    );
  }
}
