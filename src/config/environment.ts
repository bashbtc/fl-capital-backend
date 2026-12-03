import { parseCustomersConfig } from '../customers/customers.config.js';
import { parseCompanyChecksConfig } from '../company-checks/company-checks.config.js';
import { parseKycConfig } from '../kyc/kyc.config.js';
import { parseDocumentsConfig } from '../documents/documents.config.js';
import { parseAuthConfig } from '../auth/auth.config.js';
import { parseDatabaseConfig } from '../database/database.config.js';
import { parseGeoipConfig } from '../geoip/geoip.config.js';
import { parseSessionsConfig } from '../sessions/sessions.config.js';
import { parseAppConfig } from './app.config.js';
import type {
  EnvironmentSource,
  ValidatedEnvironment,
} from './configuration.types.js';

export function validateEnvironment(
  environment: EnvironmentSource,
): ValidatedEnvironment {
  const app = parseAppConfig(environment);
  const database = parseDatabaseConfig(environment);
  const auth = parseAuthConfig(environment);
  const sessions = parseSessionsConfig(environment);
  const customers = parseCustomersConfig(environment);
  const kyc = parseKycConfig(environment);
  const focus = parseCompanyChecksConfig(environment);
  const documents = parseDocumentsConfig(environment);
  const geoip = parseGeoipConfig(environment);

  return Object.freeze({
    FOCUS_ENABLED: focus.enabled,
    FOCUS_API_KEY: focus.apiKey,
    FOCUS_REQUEST_TIMEOUT_MS: focus.timeoutMs,
    FOCUS_DAILY_REQUEST_BUDGET: focus.dailyBudget,
    BEORG_ENABLED: kyc.enabled,
    BEORG_TOKEN: kyc.token,
    BEORG_MACHINE_UID: kyc.machineUid,
    BEORG_PROJECT_ID: kyc.projectId,
    BEORG_REQUEST_TIMEOUT_MS: kyc.requestTimeoutMs,
    BEORG_POLL_INTERVAL_SECONDS: kyc.pollIntervalSeconds,
    BEORG_PROCESSING_TIMEOUT_SECONDS: kyc.processingTimeoutSeconds,
    CUSTOMER_PII_KEYS: customers.encryptionKeys,
    DOCUMENT_STORAGE_PATH: documents.storagePath,
    NODE_ENV: app.nodeEnvironment,
    PORT: app.port,
    LOG_LEVEL: app.logLevel,
    API_DOCS_ENABLED: app.apiDocsEnabled,
    FRONTEND_ORIGINS: app.frontendOrigins,
    TRUST_PROXY: app.trustProxy,
    RATE_LIMIT_DEFAULT_PER_MINUTE: app.defaultRateLimitPerMinute,
    DATABASE_URL: database.url,
    DATABASE_SSL: database.ssl,
    DATABASE_SSL_REJECT_UNAUTHORIZED: database.rejectUnauthorized,
    AUTH_COOKIE_SECURE: auth.cookieSecure,
    AUTH_JWT_SECRET: auth.jwt.secret,
    AUTH_JWT_ISSUER: auth.jwt.issuer,
    AUTH_JWT_AUDIENCE: auth.jwt.audience,
    AUTH_ACCESS_TOKEN_SECONDS: auth.jwt.accessTokenSeconds,
    AUTH_REFRESH_TOKEN_SECONDS: auth.refresh.tokenSeconds,
    AUTH_REFRESH_FAMILY_SECONDS: auth.refresh.familySeconds,
    AUTH_TEMPORARY_PASSWORD_SECONDS: auth.temporaryPasswordSeconds,
    AUTH_MFA_ENCRYPTION_KEYS: auth.mfa.encryptionKeys,
    AUTH_MFA_ISSUER: auth.mfa.issuer,
    AUTH_MFA_WINDOW: auth.mfa.window,
    AUTH_MFA_MAX_ATTEMPTS: auth.mfa.maxAttempts,
    AUTH_MFA_LOCKOUT_SECONDS: auth.mfa.lockoutSeconds,
    RATE_LIMIT_SIGN_IN_PER_MINUTE: auth.rateLimit.signInPerMinute,
    RATE_LIMIT_REFRESH_PER_MINUTE: auth.rateLimit.refreshPerMinute,
    RATE_LIMIT_MFA_SETUP_PER_MINUTE: auth.rateLimit.mfaSetupPerMinute,
    AUTH_SESSION_TOUCH_SECONDS: sessions.touchIntervalSeconds,
    AUTH_SESSION_RETENTION_DAYS: sessions.retentionDays,
    AUTH_CLEANUP_INTERVAL_SECONDS: sessions.cleanupIntervalSeconds,
    GEOIP_DATABASE_PATH: geoip.databasePath,
  });
}
