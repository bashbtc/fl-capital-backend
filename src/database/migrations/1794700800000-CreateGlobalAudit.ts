import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateGlobalAudit1794700800000 implements MigrationInterface {
  name = 'CreateGlobalAudit1794700800000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
CREATE SCHEMA audit;
CREATE TYPE audit.actor_kind AS ENUM ('user', 'system', 'service');
COMMENT ON TYPE audit.actor_kind IS 'Identity namespaces of real audit actors.';
CREATE TABLE audit.event (
 event_id uuid PRIMARY KEY DEFAULT uuidv7(),
 action varchar(100) NOT NULL,
 payload_version smallint NOT NULL,
 actor_kind audit.actor_kind NOT NULL,
 actor_id varchar(200) NOT NULL,
 actor_user_id integer,
 effective_user_id integer,
 resource_type varchar(100) NOT NULL,
 resource_id varchar(200) NOT NULL,
 actor_session_uuid uuid,
 impersonation_session_uuid uuid,
 request_id varchar(128) NOT NULL,
 reason varchar(500),
 details jsonb NOT NULL DEFAULT '{}'::jsonb,
 occurred_at timestamptz(3) NOT NULL DEFAULT clock_timestamp(),
 deleted_at timestamptz,
 CONSTRAINT fk_event_actor_user FOREIGN KEY(actor_user_id) REFERENCES auth."user"(user_id) ON DELETE NO ACTION,
 CONSTRAINT fk_event_effective_user FOREIGN KEY(effective_user_id) REFERENCES auth."user"(user_id) ON DELETE NO ACTION,
 CONSTRAINT chk_event_payload_version CHECK ("payload_version" > 0),
 CONSTRAINT chk_event_identifiers CHECK (btrim(actor_id) <> '' AND actor_id = btrim(actor_id) AND btrim(resource_type) <> '' AND resource_type = btrim(resource_type) AND btrim(resource_id) <> '' AND resource_id = btrim(resource_id) AND btrim(request_id) <> '' AND request_id = btrim(request_id)),
 CONSTRAINT chk_event_actor CHECK ((actor_kind = 'user' AND actor_user_id IS NOT NULL AND effective_user_id IS NOT NULL AND actor_id = actor_user_id::text AND (impersonation_session_uuid IS NOT NULL OR effective_user_id = actor_user_id)) OR (actor_kind IN ('system', 'service') AND actor_user_id IS NULL)),
 CONSTRAINT chk_event_reason CHECK (reason IS NULL OR (reason = btrim(reason) AND char_length(reason) BETWEEN 8 AND 500)),
 CONSTRAINT chk_event_details CHECK (jsonb_typeof(details) = 'object' AND octet_length(details::text) <= 16384)
);
COMMENT ON TABLE audit.event IS 'Committed cross-feature facts with trusted actor and effective-user attribution.';
COMMENT ON COLUMN audit.event.event_id IS 'UUIDv7 event identity, independent of user and resource identifiers.';
COMMENT ON COLUMN audit.event.action IS 'Code-owned action name; the application registry validates membership.';
COMMENT ON COLUMN audit.event.payload_version IS 'Version of the feature-owned action payload schema.';
COMMENT ON COLUMN audit.event.actor_kind IS 'Identity namespace of the real human, job, or service actor.';
COMMENT ON COLUMN audit.event.actor_id IS 'Stable real actor identity within its actor-kind namespace.';
COMMENT ON COLUMN audit.event.actor_user_id IS 'Actual human actor account; null for system and service actors.';
COMMENT ON COLUMN audit.event.effective_user_id IS 'Effective account context; ordinary human actions use the real actor account.';
COMMENT ON COLUMN audit.event.resource_type IS 'Feature-owned kind of affected resource.';
COMMENT ON COLUMN audit.event.resource_id IS 'Affected resource identity validated by its owning feature.';
COMMENT ON COLUMN audit.event.actor_session_uuid IS 'Public actor session reference, never a cookie or credential.';
COMMENT ON COLUMN audit.event.impersonation_session_uuid IS 'Reserved public impersonation context reference; null until that feature is implemented.';
COMMENT ON COLUMN audit.event.request_id IS 'Backend-owned request or job correlation identity.';
COMMENT ON COLUMN audit.event.reason IS 'Bounded action-specific justification, without credentials.';
COMMENT ON COLUMN audit.event.details IS 'Versioned feature-allowlisted facts, excluding secret material.';
COMMENT ON COLUMN audit.event.occurred_at IS 'Database recording time at millisecond precision, not a commit timestamp.';
COMMENT ON COLUMN audit.event.deleted_at IS 'Controlled retention marker; ordinary application access cannot change it.';
CREATE INDEX idx_event_resource_time ON audit.event(resource_type, resource_id, occurred_at DESC, event_id DESC) WHERE deleted_at IS NULL;
CREATE INDEX idx_event_actor_time ON audit.event(actor_kind, actor_id, occurred_at DESC, event_id DESC) WHERE deleted_at IS NULL;
CREATE INDEX idx_event_impersonation_time ON audit.event(impersonation_session_uuid, occurred_at DESC, event_id DESC) WHERE deleted_at IS NULL AND impersonation_session_uuid IS NOT NULL;
CREATE FUNCTION audit.refuse_event_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Audit events are immutable'; END;
$$;
CREATE TRIGGER trg_event_immutable BEFORE UPDATE OR DELETE ON audit.event FOR EACH ROW EXECUTE FUNCTION audit.refuse_event_mutation();
CREATE TRIGGER trg_event_no_truncate BEFORE TRUNCATE ON audit.event FOR EACH STATEMENT EXECUTE FUNCTION audit.refuse_event_mutation();
REVOKE UPDATE, DELETE, TRUNCATE ON audit.event FROM PUBLIC;
DROP TABLE auth.user_administration_event;
DROP TYPE auth.user_administration_event_type;
`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    // Destructive schema rollback is for disposable tests or an explicitly reviewed release.
    await queryRunner.query(`DROP TABLE audit.event; DROP FUNCTION audit.refuse_event_mutation(); DROP TYPE audit.actor_kind; DROP SCHEMA audit;
CREATE TYPE "auth"."user_administration_event_type" AS ENUM (
        'user_created',
        'profile_updated',
        'role_changed',
        'user_blocked',
        'user_unblocked',
        'password_reset',
        'mfa_reset',
        'session_revoked'
      );
      COMMENT ON TYPE "auth"."user_administration_event_type"
        IS 'Allowlisted administrator action categories for user management.';

      CREATE TABLE "auth"."user_administration_event" (
        "user_administration_event_id" SERIAL NOT NULL,
        "actor_user_id" integer NOT NULL,
        "target_user_id" integer NOT NULL,
        "actor_session_uuid" uuid NOT NULL,
        "type" "auth"."user_administration_event_type" NOT NULL,
        "reason" character varying(500),
        "details" jsonb,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "deleted_at" TIMESTAMP WITH TIME ZONE,
        CONSTRAINT "PK_user_administration_event" PRIMARY KEY ("user_administration_event_id"),
        CONSTRAINT "FK_a6258be0f2471c92325262476a1"
          FOREIGN KEY ("actor_user_id") REFERENCES "auth"."user" ("user_id") ON DELETE NO ACTION,
        CONSTRAINT "FK_656c494c0f7808aa3c25c568ed7"
          FOREIGN KEY ("target_user_id") REFERENCES "auth"."user" ("user_id") ON DELETE NO ACTION
      );

      COMMENT ON TABLE "auth"."user_administration_event"
        IS 'Auditable administrator actions affecting user accounts.';
      COMMENT ON COLUMN "auth"."user_administration_event"."user_administration_event_id"
        IS 'Surrogate primary key for the administration event.';
      COMMENT ON COLUMN "auth"."user_administration_event"."actor_user_id"
        IS 'Administrator who performed the action.';
      COMMENT ON COLUMN "auth"."user_administration_event"."target_user_id"
        IS 'User account affected by the action.';
      COMMENT ON COLUMN "auth"."user_administration_event"."actor_session_uuid"
        IS 'Public login-session identifier used by the actor.';
      COMMENT ON COLUMN "auth"."user_administration_event"."type"
        IS 'Allowlisted administrator action category.';
      COMMENT ON COLUMN "auth"."user_administration_event"."reason"
        IS 'Bounded administrator-provided reason for the action.';
      COMMENT ON COLUMN "auth"."user_administration_event"."details"
        IS 'Sanitized allowlisted details that contain no credentials.';
      COMMENT ON COLUMN "auth"."user_administration_event"."created_at"
        IS 'Server time when the administrator action committed.';
      COMMENT ON COLUMN "auth"."user_administration_event"."deleted_at"
        IS 'Time when the event was hidden by the retention lifecycle.';

      CREATE INDEX "idx_user_administration_event_target_created"
        ON "auth"."user_administration_event"
          ("target_user_id", "created_at" DESC, "user_administration_event_id" DESC)
        WHERE "deleted_at" IS NULL;
      CREATE INDEX "idx_user_administration_event_actor_created"
        ON "auth"."user_administration_event"
          ("actor_user_id", "created_at" DESC, "user_administration_event_id" DESC)
        WHERE "deleted_at" IS NULL;
`);
  }
}
