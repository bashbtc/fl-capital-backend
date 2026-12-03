import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddUserManagement1794339387104 implements MigrationInterface {
  name = 'AddUserManagement1794339387104';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "auth"."user"
        ADD COLUMN "first_name" character varying(80),
        ADD COLUMN "middle_name" character varying(80),
        ADD COLUMN "last_name" character varying(80);

      COMMENT ON COLUMN "auth"."user"."first_name"
        IS 'Required given name for the user profile after backfill.';
      COMMENT ON COLUMN "auth"."user"."middle_name"
        IS 'Required middle name or patronymic after backfill.';
      COMMENT ON COLUMN "auth"."user"."last_name"
        IS 'Required family name for the user profile after backfill.';

      ALTER TABLE "auth"."user"
        ADD CONSTRAINT "chk_user_first_name_present"
          CHECK ("first_name" IS NOT NULL AND btrim("first_name") <> '') NOT VALID,
        ADD CONSTRAINT "chk_user_middle_name_present"
          CHECK ("middle_name" IS NOT NULL AND btrim("middle_name") <> '') NOT VALID,
        ADD CONSTRAINT "chk_user_last_name_present"
          CHECK ("last_name" IS NOT NULL AND btrim("last_name") <> '') NOT VALID;

      CREATE INDEX "idx_user_directory"
        ON "auth"."user" ("status", "role_id", "last_name", "first_name", "middle_name", "user_id")
        WHERE "deleted_at" IS NULL;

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
      CREATE INDEX "idx_login_session_user_last_seen_all"
        ON "auth"."login_session" ("user_id", "last_seen_at" DESC, "login_session_id" DESC)
        WHERE "deleted_at" IS NULL;
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP INDEX "auth"."idx_login_session_user_last_seen_all";
      DROP TABLE "auth"."user_administration_event";
      DROP TYPE "auth"."user_administration_event_type";
      DROP INDEX "auth"."idx_user_directory";
      ALTER TABLE "auth"."user"
        DROP CONSTRAINT "chk_user_last_name_present",
        DROP CONSTRAINT "chk_user_middle_name_present",
        DROP CONSTRAINT "chk_user_first_name_present",
        DROP COLUMN "last_name",
        DROP COLUMN "middle_name",
        DROP COLUMN "first_name";
    `);
  }
}
