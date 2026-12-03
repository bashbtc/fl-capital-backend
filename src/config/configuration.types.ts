export type EnvironmentSource = Readonly<Record<string, unknown>>;

export const NODE_ENVIRONMENTS = ['development', 'test', 'production'] as const;
export type NodeEnvironment = (typeof NODE_ENVIRONMENTS)[number];

export const LOG_LEVELS = [
  'fatal',
  'error',
  'warn',
  'info',
  'debug',
  'trace',
  'silent',
] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];

export type TrustProxy = boolean | number | string;

export interface ValidatedEnvironment {
  readonly FOCUS_ENABLED: boolean;
  readonly FOCUS_API_KEY: string | null;
  readonly FOCUS_REQUEST_TIMEOUT_MS: number;
  readonly FOCUS_DAILY_REQUEST_BUDGET: number;
  readonly BEORG_ENABLED: boolean;
  readonly BEORG_TOKEN: string | null;
  readonly BEORG_MACHINE_UID: string | null;
  readonly BEORG_PROJECT_ID: string | null;
  readonly BEORG_REQUEST_TIMEOUT_MS: number;
  readonly BEORG_POLL_INTERVAL_SECONDS: number;
  readonly BEORG_PROCESSING_TIMEOUT_SECONDS: number;
  readonly CUSTOMER_PII_KEYS: readonly string[];
  readonly DOCUMENT_STORAGE_PATH: string | null;
  readonly NODE_ENV: NodeEnvironment;
  readonly PORT: number;
  readonly LOG_LEVEL: LogLevel;
  readonly API_DOCS_ENABLED: boolean;
  readonly FRONTEND_ORIGINS: readonly string[];
  readonly TRUST_PROXY: TrustProxy;
  readonly RATE_LIMIT_DEFAULT_PER_MINUTE: number;
  readonly DATABASE_URL: string;
  readonly DATABASE_SSL: boolean;
  readonly DATABASE_SSL_REJECT_UNAUTHORIZED: boolean;
  readonly AUTH_COOKIE_SECURE: boolean;
  readonly AUTH_JWT_SECRET: string;
  readonly AUTH_JWT_ISSUER: string;
  readonly AUTH_JWT_AUDIENCE: string;
  readonly AUTH_ACCESS_TOKEN_SECONDS: number;
  readonly AUTH_REFRESH_TOKEN_SECONDS: number;
  readonly AUTH_REFRESH_FAMILY_SECONDS: number;
  readonly AUTH_TEMPORARY_PASSWORD_SECONDS: number;
  readonly AUTH_MFA_ENCRYPTION_KEYS: readonly string[];
  readonly AUTH_MFA_ISSUER: string;
  readonly AUTH_MFA_WINDOW: number;
  readonly AUTH_MFA_MAX_ATTEMPTS: number;
  readonly AUTH_MFA_LOCKOUT_SECONDS: number;
  readonly RATE_LIMIT_SIGN_IN_PER_MINUTE: number;
  readonly RATE_LIMIT_REFRESH_PER_MINUTE: number;
  readonly RATE_LIMIT_MFA_SETUP_PER_MINUTE: number;
  readonly AUTH_SESSION_TOUCH_SECONDS: number;
  readonly AUTH_SESSION_RETENTION_DAYS: number;
  readonly AUTH_CLEANUP_INTERVAL_SECONDS: number;
  readonly GEOIP_DATABASE_PATH: string | null;
}
