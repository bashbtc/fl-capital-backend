import { randomBytes, createHmac } from 'node:crypto';
import { writeFile, mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { NestFactory } from '@nestjs/core';
import { MfaService } from '@nestjs/authentication';
import { DataSource } from 'typeorm';
import { startPostgresTestContainer } from '../test/database/postgres-test-container.js';

const apiPort = Number(process.argv[3] ?? '3101');
if (!Number.isInteger(apiPort) || apiPort < 1 || apiPort > 65535)
  throw new Error('Browser API port must be an integer between 1 and 65535.');
// This process can only address its newly created disposable database.
const database = await startPostgresTestContainer();
const credentialsPath = process.argv[2];
if (!credentialsPath)
  throw new Error('A private test credential-file path is required.');
Object.assign(process.env, {
  CUSTOMER_PII_KEYS: randomBytes(48).toString('base64url'),
  DOCUMENT_STORAGE_PATH: resolve(credentialsPath, '..', 'documents'),
  NODE_ENV: 'test',
  PORT: String(apiPort),
  DATABASE_URL: database.getConnectionUri(),
  DATABASE_SSL: 'false',
  DATABASE_SSL_REJECT_UNAUTHORIZED: 'true',
  FRONTEND_ORIGINS: 'http://localhost:5174',
  AUTH_COOKIE_SECURE: 'false',
  AUTH_JWT_SECRET: randomBytes(48).toString('base64url'),
  AUTH_MFA_ENCRYPTION_KEYS: randomBytes(48).toString('base64url'),
  AUTH_MFA_ISSUER: 'FL Capital Browser Test',
  AUTH_MFA_MAX_ATTEMPTS: '50',
  RATE_LIMIT_DEFAULT_PER_MINUTE: '10000',
  RATE_LIMIT_SIGN_IN_PER_MINUTE: '9998',
  RATE_LIMIT_REFRESH_PER_MINUTE: '9999',
  RATE_LIMIT_MFA_SETUP_PER_MINUTE: '9997',
  GEOIP_DATABASE_PATH: '',
  LOG_LEVEL: 'silent',
  OTEL_SDK_DISABLED: 'true',
  API_DOCS_ENABLED: 'false',
  BEORG_ENABLED: 'false',
  TRUST_PROXY: 'false',
});
const compiled = (path: string) =>
  import(new URL(`../dist/${path}.js`, import.meta.url).href);
let closeApp: (() => Promise<void>) | undefined;
try {
  const { default: migrations } = await compiled('database/data-source');
  await migrations.initialize();
  await migrations.runMigrations();
  const runtimePassword = randomBytes(32).toString('hex');
  await migrations.query(
    `CREATE ROLE browser_runtime LOGIN PASSWORD '${runtimePassword}' IN ROLE flcapital_runtime`,
  );
  const runtimeUrl = new URL(database.getConnectionUri());
  runtimeUrl.username = 'browser_runtime';
  runtimeUrl.password = runtimePassword;
  process.env.DATABASE_URL = runtimeUrl.toString();
  await migrations.destroy();
  const { AppModule } = await compiled('app.module');
  const { configureApp } = await compiled('configure-app');
  const { PasswordHasherService } = await compiled(
    'auth/service/password-hasher.service',
  );
  const app = await NestFactory.create(AppModule, { logger: false });
  closeApp = () => app.close();
  configureApp(app);
  await app.init();
  const source = app.get(DataSource);
  const password = randomBytes(24).toString('base64url');
  const email = 'browser-admin@example.com';
  const hash = await app.get(PasswordHasherService).hash(password);
  const rows = await source.query<Array<{ user_id: number }>>(
    `
    INSERT INTO auth."user" (role_id, email, first_name, middle_name, last_name, password_hash)
    SELECT role_id, $1, 'Browser', 'Test', 'Administrator', $2 FROM auth.role WHERE code = 'administrator'
    RETURNING user_id`,
    [email, hash],
  );
  const userId = rows[0]!.user_id;
  const mfa = app.get(MfaService);
  const enrollment = await mfa.enroll(String(userId), email);
  if (!(await mfa.confirm(String(userId), totp(enrollment.secret))))
    throw new Error('Test MFA enrollment failed.');
  // Preparation only: the first real login must not reuse the confirmation step.
  await source.query(
    'UPDATE auth.mfa_authenticator SET last_used_step = NULL WHERE user_id = $1',
    [userId],
  );
  await mkdir(resolve(credentialsPath, '..'), { recursive: true, mode: 0o700 });
  await writeFile(
    credentialsPath,
    JSON.stringify({ email, password, secret: enrollment.secret, userId }),
    { mode: 0o600 },
  );
  await app.listen(apiPort, 'localhost');
  let closing = false;
  const close = async () => {
    if (closing) return;
    closing = true;
    await app.close();
    await database.stop();
  };
  process.once('SIGTERM', () => void close());
  process.once('SIGINT', () => void close());
} catch {
  await closeApp?.();
  await database.stop();
  console.error(
    'Isolated browser API failed to start; credentials and database details are withheld.',
  );
  process.exitCode = 1;
}

function totp(secret: string): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const char of secret.replace(/=+$/u, ''))
    bits += alphabet.indexOf(char.toUpperCase()).toString(2).padStart(5, '0');
  const bytes = Buffer.from(
    (bits.match(/.{8}/gu) ?? []).map((byte) => Number.parseInt(byte, 2)),
  );
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
  const digest = createHmac('sha1', bytes).update(counter).digest();
  const offset = digest[digest.length - 1]! & 15;
  return String(
    (digest.readUInt32BE(offset) & 0x7fffffff) % 1_000_000,
  ).padStart(6, '0');
}
