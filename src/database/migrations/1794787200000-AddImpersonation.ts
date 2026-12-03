import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddImpersonation1794787200000 implements MigrationInterface {
  name = 'AddImpersonation1794787200000';
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
CREATE TYPE auth.impersonation_end_reason AS ENUM ('manual', 'sign_out', 'expired', 'revoked');
COMMENT ON TYPE auth.impersonation_end_reason IS 'Closed terminal causes for administrator impersonation.';
CREATE TABLE auth.impersonation_session (
 impersonation_session_id uuid PRIMARY KEY DEFAULT uuidv7(),
 actor_user_id integer NOT NULL,
 target_user_id integer NOT NULL,
 actor_session_uuid uuid NOT NULL,
 actor_auth_version integer NOT NULL,
 target_auth_version integer NOT NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 expires_at timestamptz NOT NULL,
 ended_at timestamptz,
 end_reason auth.impersonation_end_reason,
 returned_at timestamptz,
 deleted_at timestamptz,
 CONSTRAINT fk_impersonation_actor FOREIGN KEY(actor_user_id) REFERENCES auth."user"(user_id) ON DELETE NO ACTION,
 CONSTRAINT fk_impersonation_target FOREIGN KEY(target_user_id) REFERENCES auth."user"(user_id) ON DELETE NO ACTION,
 CONSTRAINT fk_impersonation_actor_session FOREIGN KEY(actor_session_uuid) REFERENCES auth.login_session(session_uuid) ON DELETE NO ACTION,
 CONSTRAINT chk_impersonation_distinct_users CHECK (actor_user_id <> target_user_id),
 CONSTRAINT chk_impersonation_lifetime CHECK (expires_at > created_at AND expires_at <= created_at + interval '15 minutes'),
 CONSTRAINT chk_impersonation_end CHECK ((ended_at IS NULL AND end_reason IS NULL AND returned_at IS NULL) OR (ended_at IS NOT NULL AND end_reason IS NOT NULL))
);
COMMENT ON TABLE auth.impersonation_session IS 'Session-bound administrator impersonation lifecycle; audit facts live in the global journal.';
CREATE UNIQUE INDEX idx_impersonation_pending_actor_session ON auth.impersonation_session(actor_session_uuid) WHERE returned_at IS NULL AND deleted_at IS NULL;
CREATE INDEX idx_impersonation_active_expiry ON auth.impersonation_session(expires_at) WHERE ended_at IS NULL AND deleted_at IS NULL;
COMMENT ON COLUMN audit.event.impersonation_session_uuid IS 'Public impersonation lifecycle correlation reference; never a credential.';
`);
    const comments: Record<string, string> = {
      impersonation_session_id:
        'Public correlation identity; not a credential.',
      actor_user_id: 'Administrator who initiated the mode.',
      target_user_id:
        'Effective regular user; never a customer or administrator.',
      actor_session_uuid:
        'Original administrator login session; its credentials are preserved.',
      actor_auth_version: 'Administrator security version at entry.',
      target_auth_version: 'Effective user security version at entry.',
      created_at: 'Time the mode was entered.',
      expires_at:
        'Absolute deadline; refreshing authentication never extends it.',
      ended_at: 'Terminal lifecycle time, including expiry or revocation.',
      end_reason: 'Terminal cause: manual, sign_out, expired, or revoked.',
      returned_at:
        'Explicit acknowledgement of return to the original identity; prevents silent privilege restoration.',
      deleted_at:
        'Soft-deletion marker; lifecycle records are not physically deleted at runtime.',
    };
    for (const [column, comment] of Object.entries(comments))
      await queryRunner.query(
        `COMMENT ON COLUMN auth.impersonation_session.${column} IS '${comment.replaceAll("'", "''")}'`,
      );
  }
  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'DROP TABLE auth.impersonation_session; DROP TYPE auth.impersonation_end_reason',
    );
    await queryRunner.query(
      "COMMENT ON COLUMN audit.event.impersonation_session_uuid IS 'Reserved public impersonation context reference; null until that feature is implemented.'",
    );
  }
}
