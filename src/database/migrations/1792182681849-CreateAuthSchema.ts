import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateAuthSchema1792182681849 implements MigrationInterface {
  name = 'CreateAuthSchema1792182681849';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE SCHEMA "auth";

      CREATE TYPE "auth"."user_status"
        AS ENUM ('active', 'disabled', 'locked');
      COMMENT ON TYPE "auth"."user_status"
        IS 'Lifecycle state of a back-office user account.';

      CREATE TYPE "auth"."role_code"
        AS ENUM ('administrator', 'user');
      COMMENT ON TYPE "auth"."role_code"
        IS 'Fixed application roles assignable to back-office users.';

      CREATE TYPE "auth"."session_revoke_reason"
        AS ENUM (
          'user_sign_out',
          'sign_out_all',
          'password_change',
          'password_reset',
          'mfa_change',
          'account_disabled',
          'refresh_reuse',
          'token_revoked'
        );
      COMMENT ON TYPE "auth"."session_revoke_reason"
        IS 'Reason a login session and refresh-token family were revoked.';

      CREATE TYPE "auth"."session_device_type"
        AS ENUM ('desktop', 'mobile', 'tablet', 'unknown');
      COMMENT ON TYPE "auth"."session_device_type"
        IS 'Normalized client-device category used for session display.';

      CREATE TYPE "auth"."authentication_method"
        AS ENUM ('pwd', 'mfa');
      COMMENT ON TYPE "auth"."authentication_method"
        IS 'Authentication method completed when a login session was opened.';

      CREATE TABLE "auth"."role" (
        "role_id" SERIAL NOT NULL,
        "code" "auth"."role_code" NOT NULL,
        "name" character varying(128) NOT NULL,
        "description" text,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "deleted_at" TIMESTAMP WITH TIME ZONE,

        CONSTRAINT "UQ_ee999bb389d7ac0fd967172c41f" UNIQUE ("code"),
        CONSTRAINT "PK_df46160e6aa79943b83c81e496e" PRIMARY KEY ("role_id")
      );
      COMMENT ON TABLE "auth"."role"
        IS 'Reference roles assignable to back-office users.';
      COMMENT ON COLUMN "auth"."role"."role_id" IS 'Surrogate primary key for the role.';
      COMMENT ON COLUMN "auth"."role"."code" IS 'Stable application role code constrained by auth.role_code.';
      COMMENT ON COLUMN "auth"."role"."name" IS 'Human-readable role name.';
      COMMENT ON COLUMN "auth"."role"."description" IS 'Explanation of the role''s intended responsibility.';
      COMMENT ON COLUMN "auth"."role"."created_at" IS 'Time when the role was created.';
      COMMENT ON COLUMN "auth"."role"."updated_at" IS 'Time when the role metadata was last updated.';
      COMMENT ON COLUMN "auth"."role"."deleted_at" IS 'Time when the role was soft-deleted.';

      INSERT INTO "auth"."role" ("code", "name", "description")
      VALUES
        ('administrator', 'Administrator', 'Full back-office administration access.'),
        ('user', 'User', 'Standard back-office access.');

      CREATE TABLE "auth"."user" (
        "user_id" SERIAL NOT NULL,
        "role_id" integer NOT NULL,
        "email" character varying(320) NOT NULL,
        "password_hash" text NOT NULL,
        "must_change_password" boolean NOT NULL DEFAULT false,
        "temporary_password_expires_at" TIMESTAMP WITH TIME ZONE,
        "status" "auth"."user_status" NOT NULL DEFAULT 'active',
        "auth_version" integer NOT NULL DEFAULT '1',
        "last_signed_in_at" TIMESTAMP WITH TIME ZONE,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "deleted_at" TIMESTAMP WITH TIME ZONE,

        CONSTRAINT "UQ_e12875dfb3b1d92d7d7c5377e22" UNIQUE ("email"),
        CONSTRAINT "chk_user_temporary_password_state"
          CHECK (
            "must_change_password" =
              ("temporary_password_expires_at" IS NOT NULL)
          ),
        CONSTRAINT "chk_user_auth_version_positive" CHECK ("auth_version" > 0),
        CONSTRAINT "PK_758b8ce7c18b9d347461b30228d" PRIMARY KEY ("user_id"),
        CONSTRAINT "FK_fb2e442d14add3cefbdf33c4561"
          FOREIGN KEY ("role_id")
          REFERENCES "auth"."role" ("role_id")
          ON DELETE NO ACTION
          ON UPDATE NO ACTION
      );
      COMMENT ON TABLE "auth"."user" IS 'Back-office user accounts.';
      COMMENT ON COLUMN "auth"."user"."user_id" IS 'Surrogate primary key for the user account.';
      COMMENT ON COLUMN "auth"."user"."role_id" IS 'Foreign key to the user''s current role.';
      COMMENT ON COLUMN "auth"."user"."email" IS 'Normalized email address used to sign in.';
      COMMENT ON COLUMN "auth"."user"."password_hash" IS 'Versioned encoded Argon2id password hash.';
      COMMENT ON COLUMN "auth"."user"."must_change_password" IS 'Whether a temporary password must be replaced before sign-in.';
      COMMENT ON COLUMN "auth"."user"."temporary_password_expires_at" IS 'Expiry time of the administrator-issued temporary password.';
      COMMENT ON COLUMN "auth"."user"."status" IS 'Account state: active, disabled, or locked.';
      COMMENT ON COLUMN "auth"."user"."auth_version" IS 'Credential epoch used to invalidate all existing credentials.';
      COMMENT ON COLUMN "auth"."user"."last_signed_in_at" IS 'Time of the most recent fully completed sign-in.';
      COMMENT ON COLUMN "auth"."user"."created_at" IS 'Time when the account was created.';
      COMMENT ON COLUMN "auth"."user"."updated_at" IS 'Time when the account row was last updated.';
      COMMENT ON COLUMN "auth"."user"."deleted_at" IS 'Time when the user account was soft-deleted.';
      CREATE INDEX "idx_user_role_id" ON "auth"."user" ("role_id");

      CREATE TABLE "auth"."refresh_token_family" (
        "refresh_token_family_id" SERIAL NOT NULL,
        "family_key" character varying(64) NOT NULL,
        "user_id" integer NOT NULL,
        "session_uuid" uuid NOT NULL,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "expires_at" TIMESTAMP WITH TIME ZONE NOT NULL,
        "revoked_at" TIMESTAMP WITH TIME ZONE,
        "revoke_reason" "auth"."session_revoke_reason",
        "claims" jsonb,
        "deleted_at" TIMESTAMP WITH TIME ZONE,

        CONSTRAINT "UQ_a6ae276ddf277be4dcce85c2baa" UNIQUE ("family_key"),
        CONSTRAINT "UQ_027de13cb1a6ab17279eb0121dd" UNIQUE ("session_uuid"),
        CONSTRAINT "uq_refresh_token_family_link"
          UNIQUE ("refresh_token_family_id", "session_uuid", "user_id"),
        CONSTRAINT "chk_refresh_token_family_revocation_state"
          CHECK (
            ("revoked_at" IS NULL AND "revoke_reason" IS NULL)
            OR ("revoked_at" IS NOT NULL AND "revoke_reason" IS NOT NULL)
          ),
        CONSTRAINT "PK_17ac78b783e25d280d5169a4485"
          PRIMARY KEY ("refresh_token_family_id"),
        CONSTRAINT "FK_948e95012c850c41a76037938b2"
          FOREIGN KEY ("user_id")
          REFERENCES "auth"."user" ("user_id")
          ON DELETE NO ACTION
          ON UPDATE NO ACTION
      );
      COMMENT ON TABLE "auth"."refresh_token_family" IS 'Refresh-token rotation families bound to login sessions.';
      COMMENT ON COLUMN "auth"."refresh_token_family"."refresh_token_family_id" IS 'Surrogate primary key for the refresh-token family.';
      COMMENT ON COLUMN "auth"."refresh_token_family"."family_key" IS 'Opaque internal identifier used by the authentication library.';
      COMMENT ON COLUMN "auth"."refresh_token_family"."user_id" IS 'User who owns the refresh-token family.';
      COMMENT ON COLUMN "auth"."refresh_token_family"."session_uuid" IS 'Public login-session identifier carried in access tokens.';
      COMMENT ON COLUMN "auth"."refresh_token_family"."created_at" IS 'Time when the refresh-token family was created.';
      COMMENT ON COLUMN "auth"."refresh_token_family"."expires_at" IS 'Absolute deadline after which the family cannot rotate.';
      COMMENT ON COLUMN "auth"."refresh_token_family"."revoked_at" IS 'Time when the complete family was revoked.';
      COMMENT ON COLUMN "auth"."refresh_token_family"."revoke_reason" IS 'Allowlisted reason why the family was revoked.';
      COMMENT ON COLUMN "auth"."refresh_token_family"."claims" IS 'Fixed validated access-token claims retained across rotations.';
      COMMENT ON COLUMN "auth"."refresh_token_family"."deleted_at" IS 'Time when the refresh-token family was soft-deleted.';
      CREATE INDEX "idx_refresh_token_family_user_id"
        ON "auth"."refresh_token_family" ("user_id");
      CREATE INDEX "idx_refresh_token_family_active_expires_at"
        ON "auth"."refresh_token_family" ("expires_at")
        WHERE "deleted_at" IS NULL;
      CREATE INDEX "idx_refresh_token_family_active_revoked_at"
        ON "auth"."refresh_token_family" ("revoked_at")
        WHERE "deleted_at" IS NULL AND "revoked_at" IS NOT NULL;

      CREATE TABLE "auth"."login_session" (
        "login_session_id" SERIAL NOT NULL,
        "session_uuid" uuid NOT NULL,
        "user_id" integer NOT NULL,
        "refresh_token_family_id" integer NOT NULL,
        "auth_version" integer NOT NULL,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "last_seen_at" TIMESTAMP WITH TIME ZONE NOT NULL,
        "last_refreshed_at" TIMESTAMP WITH TIME ZONE,
        "expires_at" TIMESTAMP WITH TIME ZONE NOT NULL,
        "revoked_at" TIMESTAMP WITH TIME ZONE,
        "revoke_reason" "auth"."session_revoke_reason",
        "sign_in_ip" inet,
        "sign_in_country_code" character(2),
        "sign_in_region" character varying(128),
        "sign_in_city" character varying(128),
        "last_ip" inet,
        "last_ip_changed_at" TIMESTAMP WITH TIME ZONE,
        "last_user_agent" character varying(1024),
        "last_browser_name" character varying(100),
        "last_browser_version" character varying(50),
        "last_os_name" character varying(100),
        "last_os_version" character varying(50),
        "last_device_type" "auth"."session_device_type",
        "last_country_code" character(2),
        "last_region" character varying(128),
        "last_city" character varying(128),
        "authentication_methods" "auth"."authentication_method" array NOT NULL,
        "deleted_at" TIMESTAMP WITH TIME ZONE,

        CONSTRAINT "UQ_490c5d4c6caf92d3160c5fb4217" UNIQUE ("session_uuid"),
        CONSTRAINT "UQ_5e61f945ea2b9db0b9184c4727e" UNIQUE ("refresh_token_family_id"),
        CONSTRAINT "REL_59ec4ff8779cfb29d4d7ff9873"
          UNIQUE ("refresh_token_family_id", "session_uuid", "user_id"),
        CONSTRAINT "chk_login_session_authentication_methods"
          CHECK (
            "authentication_methods" = ARRAY['pwd']::auth.authentication_method[]
            OR "authentication_methods" = ARRAY['pwd', 'mfa']::auth.authentication_method[]
          ),
        CONSTRAINT "chk_login_session_revocation_state"
          CHECK (
            ("revoked_at" IS NULL AND "revoke_reason" IS NULL)
            OR ("revoked_at" IS NOT NULL AND "revoke_reason" IS NOT NULL)
          ),
        CONSTRAINT "PK_cd7af30dbeea2b6d96dbd1dcbd0"
          PRIMARY KEY ("login_session_id"),
        CONSTRAINT "FK_1ab0019b1dcfb7c79a4257e8f28"
          FOREIGN KEY ("user_id")
          REFERENCES "auth"."user" ("user_id")
          ON DELETE NO ACTION
          ON UPDATE NO ACTION,
        CONSTRAINT "FK_59ec4ff8779cfb29d4d7ff9873a"
          FOREIGN KEY ("refresh_token_family_id", "session_uuid", "user_id")
          REFERENCES "auth"."refresh_token_family"
            ("refresh_token_family_id", "session_uuid", "user_id")
          ON DELETE NO ACTION
          ON UPDATE NO ACTION
      );
      COMMENT ON TABLE "auth"."login_session" IS 'Login-session lifecycle and current client summary.';
      COMMENT ON COLUMN "auth"."login_session"."login_session_id" IS 'Surrogate primary key for the login session.';
      COMMENT ON COLUMN "auth"."login_session"."session_uuid" IS 'Random public session identifier carried in the JWT sid claim.';
      COMMENT ON COLUMN "auth"."login_session"."user_id" IS 'User who owns the login session.';
      COMMENT ON COLUMN "auth"."login_session"."refresh_token_family_id" IS 'Refresh-token family uniquely linked to this login session.';
      COMMENT ON COLUMN "auth"."login_session"."auth_version" IS 'Snapshot of the user''s credential epoch at sign-in.';
      COMMENT ON COLUMN "auth"."login_session"."created_at" IS 'Time when the complete sign-in succeeded.';
      COMMENT ON COLUMN "auth"."login_session"."last_seen_at" IS 'Time of the latest throttled authenticated activity.';
      COMMENT ON COLUMN "auth"."login_session"."last_refreshed_at" IS 'Time of the most recent successful refresh-token rotation.';
      COMMENT ON COLUMN "auth"."login_session"."expires_at" IS 'Absolute session deadline shared with its refresh-token family.';
      COMMENT ON COLUMN "auth"."login_session"."revoked_at" IS 'Time when the session was invalidated.';
      COMMENT ON COLUMN "auth"."login_session"."revoke_reason" IS 'Allowlisted reason why the session was revoked.';
      COMMENT ON COLUMN "auth"."login_session"."sign_in_ip" IS 'Trusted normalized client address observed at sign-in.';
      COMMENT ON COLUMN "auth"."login_session"."sign_in_country_code" IS 'Approximate ISO country code derived at sign-in.';
      COMMENT ON COLUMN "auth"."login_session"."sign_in_region" IS 'Approximate GeoIP region derived at sign-in.';
      COMMENT ON COLUMN "auth"."login_session"."sign_in_city" IS 'Approximate GeoIP city derived at sign-in.';
      COMMENT ON COLUMN "auth"."login_session"."last_ip" IS 'Most recent trusted normalized client address.';
      COMMENT ON COLUMN "auth"."login_session"."last_ip_changed_at" IS 'Time when the latest address last changed after sign-in.';
      COMMENT ON COLUMN "auth"."login_session"."last_user_agent" IS 'Latest bounded raw User-Agent retained for reparsing.';
      COMMENT ON COLUMN "auth"."login_session"."last_browser_name" IS 'Latest parsed browser name for display only.';
      COMMENT ON COLUMN "auth"."login_session"."last_browser_version" IS 'Latest parsed browser version for display only.';
      COMMENT ON COLUMN "auth"."login_session"."last_os_name" IS 'Latest parsed operating-system name for display only.';
      COMMENT ON COLUMN "auth"."login_session"."last_os_version" IS 'Latest parsed operating-system version for display only.';
      COMMENT ON COLUMN "auth"."login_session"."last_device_type" IS 'Latest allowlisted client display category.';
      COMMENT ON COLUMN "auth"."login_session"."last_country_code" IS 'Approximate ISO country code derived from the latest public IP.';
      COMMENT ON COLUMN "auth"."login_session"."last_region" IS 'Approximate GeoIP region for the latest public IP.';
      COMMENT ON COLUMN "auth"."login_session"."last_city" IS 'Approximate GeoIP city for the latest public IP.';
      COMMENT ON COLUMN "auth"."login_session"."authentication_methods" IS 'Methods used at sign-in: pwd, optionally followed by mfa.';
      COMMENT ON COLUMN "auth"."login_session"."deleted_at" IS 'Time when the login session was soft-deleted.';
      CREATE INDEX "idx_login_session_active_expires_at"
        ON "auth"."login_session" ("expires_at")
        WHERE "deleted_at" IS NULL;
      CREATE INDEX "idx_login_session_active_user_last_seen"
        ON "auth"."login_session" ("user_id", "last_seen_at")
        WHERE "revoked_at" IS NULL AND "deleted_at" IS NULL;

      CREATE TYPE "auth"."login_session_activity_type"
        AS ENUM ('sign_in', 'access', 'refresh');
      COMMENT ON TYPE "auth"."login_session_activity_type"
        IS 'Factual request source for a retained login-session activity entry.';

      CREATE TABLE "auth"."login_session_activity" (
        "login_session_activity_id" SERIAL NOT NULL,
        "login_session_id" integer NOT NULL,
        "occurred_at" TIMESTAMP WITH TIME ZONE NOT NULL,
        "activity_type" "auth"."login_session_activity_type" NOT NULL,
        "ip_address" inet,
        "country_code" character(2),
        "region" character varying(128),
        "city" character varying(128),
        "user_agent" character varying(1024),
        "browser_name" character varying(100),
        "browser_version" character varying(50),
        "os_name" character varying(100),
        "os_version" character varying(50),
        "device_type" "auth"."session_device_type",
        "deleted_at" TIMESTAMP WITH TIME ZONE,

        CONSTRAINT "PK_1067ce32c5b9d363b13c0b80459"
          PRIMARY KEY ("login_session_activity_id"),
        CONSTRAINT "FK_d669e2ec7625524601783e97d02"
          FOREIGN KEY ("login_session_id")
          REFERENCES "auth"."login_session" ("login_session_id")
          ON DELETE NO ACTION
          ON UPDATE NO ACTION
      );
      COMMENT ON TABLE "auth"."login_session_activity" IS 'Immutable request-metadata history for a login session.';
      COMMENT ON COLUMN "auth"."login_session_activity"."login_session_activity_id" IS 'Surrogate primary key for the session activity entry.';
      COMMENT ON COLUMN "auth"."login_session_activity"."login_session_id" IS 'Login session that owns this activity entry.';
      COMMENT ON COLUMN "auth"."login_session_activity"."occurred_at" IS 'Server time when the activity occurred.';
      COMMENT ON COLUMN "auth"."login_session_activity"."activity_type" IS 'Factual source of the observed activity.';
      COMMENT ON COLUMN "auth"."login_session_activity"."ip_address" IS 'Trusted normalized client address.';
      COMMENT ON COLUMN "auth"."login_session_activity"."country_code" IS 'Approximate ISO country code returned by DB-IP.';
      COMMENT ON COLUMN "auth"."login_session_activity"."region" IS 'Approximate region returned by DB-IP.';
      COMMENT ON COLUMN "auth"."login_session_activity"."city" IS 'Approximate city returned by DB-IP.';
      COMMENT ON COLUMN "auth"."login_session_activity"."user_agent" IS 'Bounded raw User-Agent retained for reparsing.';
      COMMENT ON COLUMN "auth"."login_session_activity"."browser_name" IS 'Parsed browser name for display.';
      COMMENT ON COLUMN "auth"."login_session_activity"."browser_version" IS 'Parsed browser version for display.';
      COMMENT ON COLUMN "auth"."login_session_activity"."os_name" IS 'Parsed operating-system name for display.';
      COMMENT ON COLUMN "auth"."login_session_activity"."os_version" IS 'Parsed operating-system version for display.';
      COMMENT ON COLUMN "auth"."login_session_activity"."device_type" IS 'Allowlisted client display category.';
      COMMENT ON COLUMN "auth"."login_session_activity"."deleted_at" IS 'Time when the activity entry was soft-deleted.';
      CREATE INDEX "idx_login_session_activity_session_occurred"
        ON "auth"."login_session_activity"
          ("login_session_id", "occurred_at" DESC, "login_session_activity_id" DESC)
        WHERE "deleted_at" IS NULL;

      CREATE TABLE "auth"."refresh_token" (
        "refresh_token_id" SERIAL NOT NULL,
        "token_hash" character varying(64) NOT NULL,
        "refresh_token_family_id" integer NOT NULL,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "expires_at" TIMESTAMP WITH TIME ZONE NOT NULL,
        "used_at" TIMESTAMP WITH TIME ZONE,
        "deleted_at" TIMESTAMP WITH TIME ZONE,

        CONSTRAINT "UQ_f0812282fad2e352cdaf83ef0a9" UNIQUE ("token_hash"),
        CONSTRAINT "PK_38622f85836f4e77b3230e39f31" PRIMARY KEY ("refresh_token_id"),
        CONSTRAINT "FK_27b4108ac4f7fb1b37bb45d1ae8"
          FOREIGN KEY ("refresh_token_family_id")
          REFERENCES "auth"."refresh_token_family" ("refresh_token_family_id")
          ON DELETE NO ACTION
          ON UPDATE NO ACTION
      );
      COMMENT ON TABLE "auth"."refresh_token" IS 'Single-use rotations belonging to refresh-token families.';
      COMMENT ON COLUMN "auth"."refresh_token"."refresh_token_id" IS 'Surrogate primary key for one refresh-token rotation.';
      COMMENT ON COLUMN "auth"."refresh_token"."token_hash" IS 'SHA-256-derived identifier of the opaque refresh token.';
      COMMENT ON COLUMN "auth"."refresh_token"."refresh_token_family_id" IS 'Refresh-token family that owns this rotation.';
      COMMENT ON COLUMN "auth"."refresh_token"."created_at" IS 'Time when this refresh-token rotation was created.';
      COMMENT ON COLUMN "auth"."refresh_token"."expires_at" IS 'Idle deadline for this refresh-token rotation.';
      COMMENT ON COLUMN "auth"."refresh_token"."used_at" IS 'Time when this single-use refresh token was consumed.';
      COMMENT ON COLUMN "auth"."refresh_token"."deleted_at" IS 'Time when the refresh-token rotation was soft-deleted.';
      CREATE INDEX "idx_refresh_token_family_id"
        ON "auth"."refresh_token" ("refresh_token_family_id");
      CREATE INDEX "idx_refresh_token_active_expires_at"
        ON "auth"."refresh_token" ("expires_at")
        WHERE "deleted_at" IS NULL;

      CREATE TABLE "auth"."mfa_authenticator" (
        "mfa_authenticator_id" SERIAL NOT NULL,
        "user_id" integer NOT NULL,
        "secret" text,
        "confirmed" boolean NOT NULL DEFAULT false,
        "pending_secret" text,
        "last_used_step" bigint,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "deleted_at" TIMESTAMP WITH TIME ZONE,

        CONSTRAINT "chk_mfa_authenticator_secret_state"
          CHECK (
            ("deleted_at" IS NULL AND "secret" IS NOT NULL)
            OR (
              "deleted_at" IS NOT NULL
              AND "secret" IS NULL
              AND "pending_secret" IS NULL
              AND "confirmed" = false
            )
          ),
        CONSTRAINT "PK_1555f33acc5c37299ba6e7df731"
          PRIMARY KEY ("mfa_authenticator_id"),
        CONSTRAINT "FK_0606de36820029ef5a4c4ecf3bd"
          FOREIGN KEY ("user_id")
          REFERENCES "auth"."user" ("user_id")
          ON DELETE NO ACTION
          ON UPDATE NO ACTION
      );
      COMMENT ON TABLE "auth"."mfa_authenticator" IS 'Current and retired TOTP authenticators for users.';
      COMMENT ON COLUMN "auth"."mfa_authenticator"."mfa_authenticator_id" IS 'Surrogate primary key for the TOTP authenticator.';
      COMMENT ON COLUMN "auth"."mfa_authenticator"."user_id" IS 'User who owns this TOTP authenticator.';
      COMMENT ON COLUMN "auth"."mfa_authenticator"."secret" IS 'Encrypted active TOTP secret, scrubbed after soft deletion.';
      COMMENT ON COLUMN "auth"."mfa_authenticator"."confirmed" IS 'Whether the user proved that the active authenticator works.';
      COMMENT ON COLUMN "auth"."mfa_authenticator"."pending_secret" IS 'Encrypted replacement secret awaiting confirmation.';
      COMMENT ON COLUMN "auth"."mfa_authenticator"."last_used_step" IS 'Latest accepted TOTP time step for replay protection.';
      COMMENT ON COLUMN "auth"."mfa_authenticator"."created_at" IS 'Time when the authenticator was first enrolled.';
      COMMENT ON COLUMN "auth"."mfa_authenticator"."updated_at" IS 'Time when the authenticator state was last updated.';
      COMMENT ON COLUMN "auth"."mfa_authenticator"."deleted_at" IS 'Time when the TOTP authenticator was soft-deleted.';
      CREATE UNIQUE INDEX "uq_mfa_authenticator_active_user"
        ON "auth"."mfa_authenticator" ("user_id")
        WHERE "deleted_at" IS NULL;

      CREATE TABLE "auth"."mfa_failure" (
        "mfa_failure_id" SERIAL NOT NULL,
        "user_id" integer NOT NULL,
        "failed_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "deleted_at" TIMESTAMP WITH TIME ZONE,

        CONSTRAINT "PK_b43d08a2e4e607141840180dbbb"
          PRIMARY KEY ("mfa_failure_id"),
        CONSTRAINT "FK_424788153a2188917709f533dac"
          FOREIGN KEY ("user_id")
          REFERENCES "auth"."user" ("user_id")
          ON DELETE NO ACTION
          ON UPDATE NO ACTION
      );
      COMMENT ON TABLE "auth"."mfa_failure" IS 'Rate-limit evidence for failed MFA attempts.';
      COMMENT ON COLUMN "auth"."mfa_failure"."mfa_failure_id" IS 'Surrogate primary key for one failed MFA attempt.';
      COMMENT ON COLUMN "auth"."mfa_failure"."user_id" IS 'User whose MFA verification failed.';
      COMMENT ON COLUMN "auth"."mfa_failure"."failed_at" IS 'Time when the failed MFA attempt was recorded.';
      COMMENT ON COLUMN "auth"."mfa_failure"."deleted_at" IS 'Time when the MFA failure record was soft-deleted.';
      CREATE INDEX "idx_mfa_failure_active_user_failed_at"
        ON "auth"."mfa_failure" ("user_id", "failed_at")
        WHERE "deleted_at" IS NULL;
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP TABLE "auth"."mfa_failure";
      DROP TABLE "auth"."mfa_authenticator";
      DROP TABLE "auth"."refresh_token";
      DROP TABLE "auth"."login_session_activity";
      DROP TABLE "auth"."login_session";
      DROP TABLE "auth"."refresh_token_family";
      DROP TABLE "auth"."user";
      DROP TABLE "auth"."role";
      DROP TYPE "auth"."role_code";
      DROP TYPE "auth"."login_session_activity_type";
      DROP TYPE "auth"."authentication_method";
      DROP TYPE "auth"."session_device_type";
      DROP TYPE "auth"."session_revoke_reason";
      DROP TYPE "auth"."user_status";
      DROP SCHEMA "auth";
    `);
  }
}
