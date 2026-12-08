import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Test } from '@nestjs/testing';
import { MfaService } from '@nestjs/authentication';
import type { INestApplication } from '@nestjs/common';
import type { Server } from 'node:http';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { configureApp } from '../../src/configure-app.js';
import { PasswordHasherService } from '../../src/auth/service/password-hasher.service.js';
import { APPLICATION_ENVIRONMENT_KEYS } from '../../src/config/configuration.keys.js';
import { createTestDataSource } from '../database/test-data-source.js';
import {
  startPostgresTestContainer,
  type StartedTestDatabase,
} from '../database/postgres-test-container.js';
import { createTestUser } from '../fixtures/user.fixture.js';
import { AuditEventEntity } from '../../src/audit/entity/audit-event.entity.js';
import { CustomerEntity } from '../../src/customers/entity/customer.entity.js';
import { CustomerIdentityDocumentEntity } from '../../src/customers/entity/customer-identity-document.entity.js';
import type {
  CustomerDetailResponseDto,
  CustomerPersonResponseDto,
  CustomerIdentityDocumentResponseDto,
  CustomerConsentResponseDto,
  CustomerWalletResponseDto,
  DocumentFileResponseDto,
} from '../../src/customers/dto/customer-response.dto.js';
import { DocumentReconciliationService } from '../../src/documents/service/document-reconciliation.service.js';
import { DOCUMENT_MAX_BYTES } from '../../src/documents/document-format.js';
import { DocumentFileEntity } from '../../src/documents/entity/document-file.entity.js';
import { TEST_PNG, customerZip } from '../fixtures/document.fixture.js';

const origin = 'http://localhost:5174';
describe('customer HTTP API with real authentication and PostgreSQL', () => {
  let database: StartedTestDatabase,
    source: DataSource,
    app: INestApplication,
    server: Server,
    directory: string;
  let admin: ReturnType<typeof request.agent>,
    regular: ReturnType<typeof request.agent>;
  const previous = new Map<string, string | undefined>();
  beforeAll(async () => {
    for (const key of APPLICATION_ENVIRONMENT_KEYS) {
      previous.set(key, process.env[key]);
      delete process.env[key];
    }
    database = await startPostgresTestContainer();
    source = createTestDataSource(database.getConnectionUri());
    await source.initialize();
    await source.runMigrations();
    const runtimePassword = randomBytes(32).toString('hex');
    await source.query(
      `CREATE ROLE customer_http_runtime LOGIN PASSWORD '${runtimePassword}' IN ROLE flcapital_runtime`,
    );
    const runtimeUrl = new URL(database.getConnectionUri());
    runtimeUrl.username = 'customer_http_runtime';
    runtimeUrl.password = runtimePassword;
    directory = await mkdtemp(join(tmpdir(), 'customer-http-'));
    Object.assign(process.env, {
      NODE_ENV: 'test',
      DATABASE_URL: runtimeUrl.toString(),
      DATABASE_SSL: 'false',
      FRONTEND_ORIGINS: origin,
      AUTH_COOKIE_SECURE: 'false',
      AUTH_JWT_SECRET: randomBytes(48).toString('base64url'),
      AUTH_MFA_ENCRYPTION_KEYS: randomBytes(48).toString('base64url'),
      CUSTOMER_PII_KEYS: randomBytes(48).toString('base64url'),
      DOCUMENT_STORAGE_PATH: directory,
      RATE_LIMIT_DEFAULT_PER_MINUTE: '10000',
      RATE_LIMIT_SIGN_IN_PER_MINUTE: '9998',
      GEOIP_DATABASE_PATH: '',
      LOG_LEVEL: 'silent',
      OTEL_SDK_DISABLED: 'true',
    });
    const { AppModule } = await import('../../src/app.module.js');
    const module = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = module.createNestApplication({ logger: false });
    configureApp(app);
    await app.init();
    server = app.getHttpServer() as Server;
    const hash = app.get(PasswordHasherService),
      mfa = app.get(MfaService);
    const signIn = async (role: 'administrator' | 'user') => {
      const password = randomBytes(24).toString('base64url'),
        email = `${role}-${randomUUID()}@example.com`,
        user = await createTestUser(source, {
          roleCode: role,
          email,
          passwordHash: await hash.hash(password),
        });
      const enrollment = await mfa.enroll(String(user.userId), email);
      await mfa.confirm(String(user.userId), totp(enrollment.secret));
      await source.query(
        'UPDATE auth.mfa_authenticator SET last_used_step=NULL WHERE user_id=$1',
        [user.userId],
      );
      const agent = request.agent(server);
      await agent
        .post('/auth/sign-in')
        .set('Origin', origin)
        .send({ email, password, totpCode: totp(enrollment.secret) })
        .expect(200);
      return agent;
    };
    admin = await signIn('administrator');
    regular = await signIn('user');
  });
  afterAll(async () => {
    await app?.close();
    await source?.destroy();
    await database?.stop();
    if (directory) await rm(directory, { recursive: true, force: true });
    for (const [key, value] of previous) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  const body = (extra: Record<string, unknown> = {}) => ({
    customerType: 'individual',
    firstName: 'Иван',
    middleName: 'Иванович',
    lastName: 'Проверяемый',
    email: `customer-${randomUUID()}@example.com`,
    phone: '+79001234567',
    telegram: '@customer_test',
    inn: '123456789012',
    ...extra,
  });
  const create = async (extra: Record<string, unknown> = {}) =>
    (
      await admin
        .post('/customers')
        .set('Origin', origin)
        .send(body(extra))
        .expect(201)
    ).body as CustomerDetailResponseDto;

  it('protects investor routes, rejects forged actors and supports a real HTTP scan-to-decision workflow', async () => {
    const customer = await create(),
      person = customer.persons[0]!;
    const path = `/customers/${customer.customerId}/investor`;
    for (const url of [
      path,
      `${path}/tests`,
      `${path}/tests/${randomUUID()}`,
    ]) {
      await request(server).get(url).expect(401);
      await regular.get(url).expect(403);
    }
    for (const [method, url] of [
      ['post', `${path}/tests`],
      ['post', `${path}/tests/${randomUUID()}/documents`],
      ['post', `${path}/tests/${randomUUID()}/attachments`],
      ['post', `${path}/tests/${randomUUID()}/complete`],
      ['post', `${path}/tests/${randomUUID()}/cancel`],
      ['delete', `${path}/tests/${randomUUID()}/attachments/${randomUUID()}`],
      ['patch', `${path}/qualification`],
    ] as const)
      await regular[method](url).set('Origin', origin).send({}).expect(403);
    await admin
      .post(`${path}/tests`)
      .set('Origin', 'https://untrusted.example')
      .send({ requestId: randomUUID() })
      .expect(403);
    await admin
      .patch(`/customers/${customer.customerId}`)
      .set('Origin', origin)
      .send({ version: customer.version, investorIsQualified: true })
      .expect(400);
    const initial = await admin.get(path).expect(200);
    expect(initial.headers['cache-control']).toBe('no-store');
    expect(initial.body).toMatchObject({
      isQualified: false,
      assignedBy: null,
      investorVersion: 1,
      turnover: { amount: '0', calculated: false },
    });
    await admin
      .post(`${path}/tests`)
      .set('Origin', origin)
      .send({ requestId: randomUUID(), assignedBy: 999 })
      .expect(400);
    await admin
      .put(
        `/customers/${customer.customerId}/persons/${person.customerPersonId}/identity-document`,
      )
      .set('Origin', origin)
      .send({
        version: person.version,
        documentTypeId: 1,
        birthDate: '1990-01-02',
        citizenship: 'Россия',
        address: 'Тестовый адрес',
        series: '4500',
        number: '123456',
        issuedAt: '2010-01-02',
        issuedBy: 'Тестовый орган',
        issuingCountry: 'Россия',
      })
      .expect(200);
    const attempt = (
      await admin
        .post(`${path}/tests`)
        .set('Origin', origin)
        .send({ requestId: randomUUID() })
        .expect(201)
    ).body;
    const doc = (
      await admin
        .post(`${path}/tests/${attempt.attemptId}/documents`)
        .set('Origin', origin)
        .send({ kind: 'questionnaire' })
        .expect(201)
    ).body;
    const preview = await admin
      .post(`${path}/documents/${doc.documentId}/preview`)
      .set('Origin', origin)
      .expect(200);
    expect(preview.body.html).toContain('Ответ:');
    expect(preview.headers['cache-control']).toBe('no-store');
    await regular
      .post(`${path}/documents/${doc.documentId}/preview`)
      .set('Origin', origin)
      .expect(403);
    await admin
      .post(`${path}/tests/${attempt.attemptId}/complete`)
      .set('Origin', origin)
      .send({
        attemptVersion: 1,
        investorVersion: 1,
        isQualified: false,
        requestId: randomUUID(),
      })
      .expect(400);
    const uploaded = (
      await admin
        .post(`/customers/${customer.customerId}/documents`)
        .set('Origin', origin)
        .field('kind', 'other')
        .attach('file', TEST_PNG, 'signed-investor-test.png')
        .expect(201)
    ).body;
    if (uploaded.state === 'pending_storage')
      await admin
        .post(
          `/customers/${customer.customerId}/documents/${uploaded.documentFileId}/finalize`,
        )
        .set('Origin', origin)
        .expect(201);
    const linked = (
      await admin
        .post(`${path}/tests/${attempt.attemptId}/attachments`)
        .set('Origin', origin)
        .send({
          attemptVersion: 1,
          fileId: uploaded.documentFileId,
          role: 'package',
        })
        .expect(201)
    ).body;
    const payload = {
      attemptVersion: linked.version,
      investorVersion: 1,
      isQualified: true,
      qualifiedOn: '2026-01-01',
      requestId: randomUUID(),
    };
    await admin
      .post(`${path}/tests/${attempt.attemptId}/complete`)
      .set('Origin', origin)
      .send({ ...payload, assignedAt: '2000-01-01' })
      .expect(400);
    const completed = await admin
      .post(`${path}/tests/${attempt.attemptId}/complete`)
      .set('Origin', origin)
      .send(payload)
      .expect(201);
    expect(completed.body).toMatchObject({
      state: 'completed',
      decisionIsQualified: true,
    });
    const result = await admin.get(path).expect(200);
    expect(result.body).toMatchObject({
      isQualified: true,
      qualifiedOn: '2026-01-01',
      investorVersion: 2,
    });
    expect(result.body.assignedBy.fullName).toBeTruthy();
    expect(result.body.assignedAt).toBeTruthy();
    await admin
      .patch(`${path}/qualification`)
      .set('Origin', origin)
      .send({
        investorVersion: 2,
        isQualified: false,
        sourceAttemptId: attempt.attemptId,
      })
      .expect(200);
    expect(
      (await admin.get(`${path}/tests/${attempt.attemptId}`).expect(200)).body
        .decisionIsQualified,
    ).toBe(true);
    await admin
      .post(`${path}/tests`)
      .set('Origin', origin)
      .send({ requestId: randomUUID() })
      .expect(201);
  });
  it('requires completed MFA and rejects invalid, oversized and tampered investor scans at HTTP boundaries', async () => {
    const password = randomBytes(24).toString('base64url');
    const user = await createTestUser(source, {
      roleCode: 'administrator',
      passwordHash: await app.get(PasswordHasherService).hash(password),
    });
    const incomplete = request.agent(server);
    await incomplete
      .post('/auth/sign-in')
      .set('Origin', origin)
      .send({ email: user.email, password })
      .expect(200);
    await incomplete.get('/customers/1/investor').expect(403);
    const customer = await create();
    const route = `/customers/${customer.customerId}/documents`;
    for (const [bytes, status] of [
      [Buffer.from('not a PNG'), 400],
      [Buffer.alloc(DOCUMENT_MAX_BYTES + 1, 1), 413],
    ] as const) {
      await admin
        .post(route)
        .set('Origin', origin)
        .field('kind', 'other')
        .attach('file', bytes, 'signed-test.png')
        .expect(status);
    }
    const uploaded = (
      await admin
        .post(route)
        .set('Origin', origin)
        .field('kind', 'other')
        .attach('file', TEST_PNG, 'signed-test.png')
        .expect(201)
    ).body as DocumentFileResponseDto;
    const stored = await source.manager.findOneByOrFail(DocumentFileEntity, {
      documentFileId: uploaded.documentFileId,
    });
    const path = join(directory, `${stored.storageKey}.blob`);
    // Synthetic test corruption proves that a real HTTP download checks stored bytes.
    const { chmod } = await import('node:fs/promises');
    await chmod(path, 0o600);
    await writeFile(path, 'tampered synthetic original');
    await admin
      .post(`${route}/${uploaded.documentFileId}/download`)
      .set('Origin', origin)
      .expect(503);
  });
  it('blocks investor actions during real administrator impersonation', async () => {
    const ordinary = await regular.get('/auth/me').expect(200);
    await admin
      .post('/auth/impersonation')
      .set('Origin', origin)
      .send({ targetUserId: ordinary.body.user.userId })
      .expect(200);
    try {
      await admin.get('/customers/1/investor').expect(403);
      await admin
        .post('/customers/1/investor/tests')
        .set('Origin', origin)
        .send({ requestId: randomUUID() })
        .expect(403);
    } finally {
      await admin
        .delete('/auth/impersonation')
        .set('Origin', origin)
        .expect(204);
    }
  });
  it('enforces admin-only access and publishes capabilities from the backend', async () => {
    await request(server).get('/customers').expect(401);
    await regular.get('/customers').expect(403);
    const ordinary = await regular.get('/auth/me').expect(200);
    expect(ordinary.body.user.capabilities).not.toContain('customer.read');
    const administrator = await admin.get('/auth/me').expect(200);
    expect(administrator.body.user.capabilities).toContain('customer.pii.read');
    expect(administrator.body.user.capabilities).toContain(
      'customer.history.read',
    );
    await regular.get('/customers/1/activity').expect(403);
    await regular
      .post('/customers')
      .set('Origin', origin)
      .send(body())
      .expect(403);
  });
  it('authorizes all Beorg history and disclosure routes and prevents unconfigured paid submissions', async () => {
    const customer = await create();
    const person = customer.persons[0]!;
    const path = `/customers/${customer.customerId}/kyc`;
    const checkId = randomUUID(),
      exchangeId = randomUUID();
    await request(server)
      .get(`${path}?personId=${person.customerPersonId}`)
      .expect(401);
    await regular
      .get(`${path}?personId=${person.customerPersonId}`)
      .expect(403);
    const page = await admin
      .get(`${path}?personId=${person.customerPersonId}`)
      .expect(200);
    expect(page.body).toEqual({ enabled: false, items: [], nextCursor: null });
    expect(page.headers['cache-control']).toBe('no-store');
    for (const route of [
      `${path}/${checkId}/reveal`,
      `${path}/${checkId}/responses/${exchangeId}/reveal`,
      `${path}/${checkId}/resolve`,
    ]) {
      await regular
        .post(route)
        .set('Origin', origin)
        .send({ acknowledged: true })
        .expect(403);
    }
    await regular.get(`${path}/${checkId}/responses`).expect(403);
    const disabled = await admin
      .post(path)
      .set('Origin', origin)
      .send({
        version: customer.version,
        personId: person.customerPersonId,
        identityDocumentId: 1,
        fileId: randomUUID(),
      })
      .expect(503);
    expect(disabled.body.errorCode).toBe('kyc_disabled');
    await admin
      .get(`${path}?personId=${person.customerPersonId}&cursor=bad`)
      .expect(400);
    await admin
      .post(`${path}/${checkId}/reveal`)
      .set('Origin', origin)
      .expect(404);
  });
  it('publishes enabled country and specimen metadata through the authenticated configuration API', async () => {
    await request(server).get('/customers/configuration').expect(401);
    await regular.get('/customers/configuration').expect(403);
    const configuration = await admin
      .get('/customers/configuration')
      .expect(200);
    expect(configuration.body.countries).toHaveLength(249);
    expect(configuration.body.countries[0]).toMatchObject({
      code: 'RU',
      name: 'Россия',
    });
    expect(configuration.body.countries).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'KZ',
          callingCode: '7',
          name: 'Казахстан',
        }),
      ]),
    );
    expect(configuration.body.documentFormats).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'am-biometric-2012-v1',
          seriesPattern: 'B[A-Z]',
        }),
      ]),
    );
  });
  it('validates specimen-specific details at the HTTP boundary and preserves date-only values', async () => {
    const customer = await create(),
      person = customer.persons[0]!;
    const url = `/customers/${customer.customerId}/persons/${person.customerPersonId}/identity-document`;
    const data = {
      version: person.version,
      documentTypeId: 2,
      formatCode: 'kz-id-v1',
      birthDate: '1992-02-29',
      citizenship: 'Беларусь',
      issuingCountry: 'Казахстан',
      address: 'Синтетический адрес',
      number: '012345678',
      issuedAt: '2020-01-01',
      issuedBy: 'Проверочный орган',
      expiresAt: '2099-01-01',
    };
    const invalid = await admin
      .put(url)
      .set('Origin', origin)
      .send({ ...data, number: 'private-123' })
      .expect(400);
    expect(invalid.body).toMatchObject({
      errorCode: 'customer_document_format_invalid',
      issues: [{ field: 'number', code: 'invalid_format' }],
    });
    expect(JSON.stringify(invalid.body)).not.toContain('private');
    await admin
      .put(url)
      .set('Origin', origin)
      .send({ ...data, birthDate: '1991-02-29' })
      .expect(400);
    await admin.put(url).set('Origin', origin).send(data).expect(200);
    const result = await admin
      .post(`${url}/reveal`)
      .set('Origin', origin)
      .expect(201);
    expect(result.body).toMatchObject({
      birthDate: '1992-02-29',
      number: '012345678',
      citizenship: 'Беларусь',
      issuingCountry: 'Казахстан',
      formatCode: 'kz-id-v1',
    });
  });
  it('validates country-specific phone ranges and lengths, including the shared +7 code', async () => {
    for (const [phoneCountry, phone] of [
      ['RU', '+77711234567'],
      ['KZ', '+79991234567'],
      ['RU', '+711111111111111'],
      ['RU', '+71111111111'],
      ['BY', '+37529123456'],
      ['GB', '+4420794600189'],
    ]) {
      const result = await admin
        .post('/customers')
        .set('Origin', origin)
        .send(body({ phoneCountry, phone }))
        .expect(400);
      expect(result.body).toMatchObject({
        errorCode: 'validation_failed',
        issues: [{ field: 'phone', code: 'invalid_format' }],
      });
      expect(JSON.stringify(result.body)).not.toContain(phone);
    }
    const created = await create({
      phoneCountry: 'KZ',
      phone: '8 (771) 123-45-67',
    });
    expect(created.phone).toBe('+77711234567');
    expect(created).not.toHaveProperty('phoneCountry');
    await admin
      .patch(`/customers/${created.customerId}`)
      .set('Origin', origin)
      .send({
        version: created.version,
        phoneCountry: 'KZ',
        phone: '+79991234567',
      })
      .expect(400);
    expect(
      (await admin.get(`/customers/${created.customerId}`).expect(200)).body
        .phone,
    ).toBe('+77711234567');
  });
  it('preserves an unedited historical phone while applying unrelated changes', async () => {
    const created = await create(),
      phone = '8 (999) 123-45-67';
    await source.manager.update(
      CustomerEntity,
      { customerId: created.customerId },
      { phone },
    );
    const result = await admin
      .patch(`/customers/${created.customerId}`)
      .set('Origin', origin)
      .send({ version: created.version, telegram: '@legacy_phone' })
      .expect(200);
    expect(result.body.phone).toBe(phone);
    await admin
      .patch(`/customers/${created.customerId}`)
      .set('Origin', origin)
      .send({ version: result.body.version, phone: '1234567' })
      .expect(400);
    expect(
      (await admin.get(`/customers/${created.customerId}`).expect(200)).body
        .phone,
    ).toBe(phone);
  });
  it('requires Telegram and middle name, rejects forged metadata, and protects mutations with CSRF', async () => {
    for (const field of ['telegram', 'middleName']) {
      const invalid = body();
      delete invalid[field as keyof typeof invalid];
      await admin
        .post('/customers')
        .set('Origin', origin)
        .send(invalid)
        .expect(400);
    }
    await admin
      .post('/customers')
      .set('Origin', 'https://untrusted.example')
      .send(body())
      .expect(403);
    await admin
      .post('/customers')
      .set('Origin', origin)
      .send(body({ createdBy: 999 }))
      .expect(400);
  });
  it('returns safe field issues for invalid contacts and INN on create and edit', async () => {
    for (const [field, value, code] of [
      ['phone', '-------', 'invalid_format'],
      ['phone', '+1234567890123456', 'invalid_format'],
      ['email', 'private-invalid-email', 'invalid_email'],
      ['inn', '12private', 'invalid_format'],
    ]) {
      const result = await admin
        .post('/customers')
        .set('Origin', origin)
        .send(body({ [field!]: value }))
        .expect(400);
      expect(result.body).toMatchObject({
        errorCode: 'validation_failed',
        issues: [{ field, code }],
      });
      expect(JSON.stringify(result.body)).not.toMatch(
        /private|regular expression|must match/u,
      );
      expect(result.body).not.toHaveProperty('message');
    }
    const customer = await create({ phone: '+7 (999) 123-45-67' });
    expect(customer.phone).toBe('+79991234567');
    const edit = await admin
      .patch(`/customers/${customer.customerId}`)
      .set('Origin', origin)
      .send({ version: customer.version, email: 'invalid-email' })
      .expect(400);
    expect(edit.body.issues).toEqual([
      { field: 'email', code: 'invalid_email' },
    ]);
    const duplicate = await admin
      .post('/customers')
      .set('Origin', origin)
      .send(body({ email: customer.email }))
      .expect(409);
    expect(duplicate.body).toMatchObject({
      errorCode: 'customer_email_exists',
      issues: [{ field: 'email', code: 'already_exists' }],
    });
  });

  it('sanitizes an unexpected audit unique violation and atomically rejects the customer write', async () => {
    await source.query(
      `CREATE FUNCTION audit.http_unrelated_unique() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.action='customer.created' THEN RAISE EXCEPTION 'private audit details' USING ERRCODE='23505', CONSTRAINT='unrelated_audit_unique'; END IF; RETURN NEW; END $$; CREATE TRIGGER http_unrelated_unique BEFORE INSERT ON audit.event FOR EACH ROW EXECUTE FUNCTION audit.http_unrelated_unique()`,
    );
    const email = `rollback-${randomUUID()}@example.com`;
    try {
      const result = await admin
        .post('/customers')
        .set('Origin', origin)
        .send(body({ email }))
        .expect(500);
      expect(result.body).toMatchObject({
        errorCode: 'internal_error',
        issues: [],
      });
      expect(JSON.stringify(result.body)).not.toMatch(
        /private|unrelated_audit|INSERT|parameters/u,
      );
      const list = await admin
        .get(`/customers?search=${encodeURIComponent(email)}`)
        .expect(200);
      expect(list.body.items).toEqual([]);
    } finally {
      await source.query(
        'DROP TRIGGER http_unrelated_unique ON audit.event; DROP FUNCTION audit.http_unrelated_unique()',
      );
    }
  });

  it('creates all four customer types with real IDs and persisted list/search results', async () => {
    const individual = await create();
    expect(individual.customerId).toBeGreaterThan(0);
    for (const extra of [
      { customerType: 'self_employed' },
      {
        customerType: 'entrepreneur',
        ogrnip: '012345678901234',
        registeredAddress: 'Адрес ИП',
      },
      {
        customerType: 'company',
        inn: '1234567890',
        companyName: 'ООО Проверка',
        kpp: '012345678',
        ogrn: '0123456789012',
        registrationPlace: 'Москва',
        legalAddress: 'Москва',
      },
    ])
      await create(extra);
    const result = await admin
      .get('/customers')
      .query({ search: individual.email })
      .expect(200);
    expect(result.body.total).toBe(1);
    expect(result.body.items[0].customerId).toBe(individual.customerId);
    expect(result.body.items[0].statistics).toEqual({
      available: false,
      turnoverRub: null,
      operationCount: null,
    });
  });
  it('rejects case-insensitive duplicate emails and stale update versions', async () => {
    const customer = await create();
    await admin
      .post('/customers')
      .set('Origin', origin)
      .send(body({ email: customer.email.toUpperCase() }))
      .expect(409);
    await admin
      .patch(`/customers/${customer.customerId}`)
      .set('Origin', origin)
      .send({ version: customer.version, telegram: '@customer_updated' })
      .expect(200);
    await admin
      .patch(`/customers/${customer.customerId}`)
      .set('Origin', origin)
      .send({ version: customer.version, phone: '+79001111111' })
      .expect(409);
  });
  it('does not disclose plaintext document details in the card and audits a real reveal', async () => {
    const customer = await create(),
      id = customer.customerId,
      person = customer.persons[0]!;
    const input = {
      version: person.version,
      documentTypeId: 1,
      birthDate: '1990-01-01',
      citizenship: 'Казахстан',
      address: 'Синтетический адрес',
      number: 'AB-CUSTOMER-123',
      issuedAt: '2020-01-01',
      issuedBy: 'Проверочный орган',
      issuingCountry: 'Казахстан',
      expiresAt: '2099-01-01',
    };
    const updated = (
      await admin
        .put(
          `/customers/${id}/persons/${person.customerPersonId}/identity-document`,
        )
        .set('Origin', origin)
        .send(input)
        .expect(200)
    ).body as CustomerIdentityDocumentResponseDto;
    expect(updated.numberMask).toContain('23');
    expect(updated).not.toHaveProperty('encryptedDetails');
    const detail = await admin.get(`/customers/${id}`).expect(200);
    expect(JSON.stringify(detail.body)).not.toContain(input.number);
    await regular
      .post(
        `/customers/${id}/persons/${person.customerPersonId}/identity-document/reveal`,
      )
      .set('Origin', origin)
      .expect(403);
    const revealed = await admin
      .post(
        `/customers/${id}/persons/${person.customerPersonId}/identity-document/reveal`,
      )
      .set('Origin', origin)
      .expect(201);
    expect(revealed.body.number).toBe(input.number);
    expect(revealed.headers['cache-control']).toBe('no-store');
    const record = await source.manager.findOneByOrFail(
      CustomerIdentityDocumentEntity,
      { customerIdentityDocumentId: updated.customerIdentityDocumentId },
    );
    expect(record.encryptedDetails).not.toContain(input.number);
    expect(
      await source.manager.countBy(AuditEventEntity, {
        resourceId: String(id),
        action: 'customer.pii_viewed',
      }),
    ).toBe(1);
    const consent = (
      await admin
        .post(`/customers/${id}/consents`)
        .set('Origin', origin)
        .send({})
        .expect(201)
    ).body as CustomerConsentResponseDto;
    const html = await admin
      .post(`/customers/${id}/consents/${consent.customerConsentId}/preview`)
      .set('Origin', origin)
      .expect(200);
    expect(html.text).not.toContain('ВРЕМЕННЫЙ ШАБЛОН');
    expect(html.text).toContain('ООО «ФОРТЛАЙТ КАПИТАЛ»');
    expect(html.text).toContain('6. Заверения:');
    expect(consent.templateVersion).toBe('fortlite-consent-2026-12-03-v2');
    expect(html.text).toContain(
      `<strong>ИНН клиента:</strong> ${customer.inn}`,
    );
    expect(consent.placeholder).toBe(false);
    expect(html.text).toContain(input.number);
  });
  it('reveals encrypted historical changes only with a dedicated admin permission and audits access', async () => {
    const customer = await create();
    const id = customer.customerId;
    const activity = await admin.get(`/customers/${id}/activity`).expect(200);
    const event = activity.body.items.find(
      (row: { action: string }) => row.action === 'customer.created',
    );
    expect(event.details.snapshotId).toBeTruthy();
    expect(JSON.stringify(activity.body)).not.toContain(customer.email);
    const path = `/customers/${id}/activity/${event.id}/reveal`;
    await admin
      .post(path)
      .set('Origin', 'https://untrusted.example')
      .expect(403);
    await regular.post(path).set('Origin', origin).expect(403);
    const result = await admin.post(path).set('Origin', origin).expect(200);
    expect(result.headers['cache-control']).toBe('no-store');
    expect(result.body.changes).toContainEqual({
      field: 'email',
      from: null,
      to: customer.email,
    });
    const other = await create();
    await admin
      .post(`/customers/${other.customerId}/activity/${event.id}/reveal`)
      .set('Origin', origin)
      .expect(404);
    await admin
      .post(`/customers/${id}/activity/not-a-uuid/reveal`)
      .set('Origin', origin)
      .expect(400);
    const audited = await admin.get(`/customers/${id}/activity`).expect(200);
    expect(
      audited.body.items.some(
        (row: { action: string }) =>
          row.action === 'customer.audit_changes_viewed',
      ),
    ).toBe(true);
    expect(JSON.stringify(audited.body)).not.toContain(customer.email);
  });

  it('rejects cross-customer representative/document references and persists company bank strings', async () => {
    const company = {
      customerType: 'company',
      inn: '1234567890',
      companyName: 'ООО Представители',
      kpp: '012345678',
      ogrn: '0123456789012',
      registrationPlace: 'Москва',
      legalAddress: 'Москва',
    };
    const first = await create(company),
      second = await create(company);
    const person = (
      await admin
        .post(`/customers/${first.customerId}/representatives`)
        .set('Origin', origin)
        .send({
          firstName: 'Анна',
          middleName: 'Петровна',
          lastName: 'Первая',
          position: 'Директор',
          authority: 'Устав',
        })
        .expect(201)
    ).body as CustomerPersonResponseDto;
    await admin
      .patch(
        `/customers/${second.customerId}/representatives/${person.customerPersonId}`,
      )
      .set('Origin', origin)
      .send({
        version: 1,
        firstName: 'Анна',
        middleName: 'Петровна',
        lastName: 'Другая',
        position: 'Директор',
        authority: 'Устав',
      })
      .expect(404);
    const bank = {
      bank: 'Банк',
      bik: '012345678',
      accountNumber: '00000000000000000001',
      correspondentAccount: '00000000000000000002',
    };
    const saved = await admin
      .post(`/customers/${first.customerId}/bank-accounts`)
      .set('Origin', origin)
      .send(bank)
      .expect(201);
    expect(saved.body.accountNumber).toBe(bank.accountNumber);
  });
  const createOwnershipCompany = () =>
    create({
      customerType: 'company',
      companyName: 'ООО Владение',
      kpp: '012345678',
      ogrn: '0123456789012',
      registrationPlace: 'Москва',
      legalAddress: 'Москва',
      inn: '1234567890',
    });

  function ownershipFixture() {
    const person = randomUUID(),
      holding = randomUUID(),
      direct = randomUUID(),
      viaHolding = randomUUID();
    return {
      parties: [
        { id: person, kind: 'person', name: 'Иван Приватный' },
        {
          id: holding,
          kind: 'company',
          name: 'Холдинг',
          registrationCountry: 'RU',
        },
      ],
      relationships: [
        {
          id: direct,
          companyId: 'root',
          ownerId: person,
          kind: 'equity',
          share: '40',
        },
        {
          id: randomUUID(),
          companyId: 'root',
          ownerId: holding,
          kind: 'equity',
          share: '60',
        },
        {
          id: viaHolding,
          companyId: holding,
          ownerId: person,
          kind: 'equity',
          share: null,
        },
      ],
      beneficiaries: [
        {
          partyId: person,
          basis: 'Синтетическое основание',
          relationshipIds: [direct, viaHolding],
        },
      ],
      evidence: [] as {
        fileId: string;
        partyIds: string[];
        relationshipIds: string[];
      }[],
    };
  }

  it('saves versioned ownership without a review, reveals only with audit, and leaves company version unchanged', async () => {
    const company = await createOwnershipCompany();
    const path = '/customers/' + company.customerId + '/ownership';
    const snapshot = ownershipFixture();
    await request(server).get(path).expect(401);
    await regular.get(path).expect(403);
    await regular
      .post(path + '/revisions/1/reveal')
      .set('Origin', origin)
      .expect(403);
    expect((await admin.get(path).expect(200)).body).toEqual({
      applicable: true,
      current: null,
    });
    await admin
      .put(path)
      .set('Origin', origin)
      .send({ expectedRevision: null, snapshot: [] })
      .expect(400);
    const first = await admin
      .put(path)
      .set('Origin', origin)
      .send({ expectedRevision: null, snapshot })
      .expect(200);
    expect(first.body).toEqual({
      revision: 1,
      savedAt: expect.any(String),
      savedBy: expect.any(String),
    });
    const revealed = await admin
      .post(path + '/revisions/1/reveal')
      .set('Origin', origin)
      .expect('Cache-Control', 'no-store')
      .expect(200);
    expect(revealed.body.snapshot.beneficiaries).toHaveLength(1);
    expect(revealed.body.snapshot.parties).toHaveLength(2);
    expect(revealed.body.snapshot.relationships).toHaveLength(3);
    const unchanged = {
      ...snapshot,
      parties: snapshot.parties.toReversed(),
      relationships: snapshot.relationships.toReversed(),
    };
    expect(
      (
        await admin
          .put(path)
          .set('Origin', origin)
          .send({ expectedRevision: 1, snapshot: unchanged })
          .expect(200)
      ).body.revision,
    ).toBe(1);
    const next = { ...snapshot, notes: 'Новая версия' };
    const responses = await Promise.all([
      admin
        .put(path)
        .set('Origin', origin)
        .send({ expectedRevision: 1, snapshot: next }),
      admin
        .put(path)
        .set('Origin', origin)
        .send({
          expectedRevision: 1,
          snapshot: { ...next, notes: 'Другая версия' },
        }),
    ]);
    expect(
      responses.map((response) => response.status).sort((a, b) => a - b),
    ).toEqual([200, 409]);
    const history = await admin.get(path + '/history').expect(200);
    expect(
      history.body.items.map((item: { revision: number }) => item.revision),
    ).toEqual([2, 1]);
    expect(JSON.stringify(history.body)).not.toContain('Иван Приватный');
    expect(
      JSON.stringify((await admin.get(path).expect(200)).body),
    ).not.toContain('Иван Приватный');
    expect(
      (await admin.get('/customers/' + company.customerId).expect(200)).body
        .version,
    ).toBe(company.version);
    const rows = await source.query<{ encrypted_snapshot: string }[]>(
      'SELECT encrypted_snapshot FROM crm.customer_ownership_revision WHERE customer_id=$1',
      [company.customerId],
    );
    expect(rows).toHaveLength(2);
    expect(JSON.stringify(rows)).not.toContain('Приватный');
    expect(JSON.stringify(rows)).not.toContain('Синтетическое');
    const audit = await source.getRepository(AuditEventEntity).findBy({
      resourceType: 'customer',
      resourceId: String(company.customerId),
    });
    expect(
      audit
        .filter((event) => event.action === 'customer.ownership_revision_saved')
        .map((event) => event.details),
    ).toEqual(expect.arrayContaining([{ revision: 1 }, { revision: 2 }]));
    expect(
      audit.filter(
        (event) => event.action === 'customer.ownership_details_viewed',
      ),
    ).toHaveLength(1);
  });

  it('keeps ownership originals private and rejects cross-customer evidence', async () => {
    const first = await createOwnershipCompany(),
      second = await createOwnershipCompany(),
      person = await create();
    const docsPath = (id: number) => '/customers/' + id + '/documents';
    const ownershipPath = (id: number) => '/customers/' + id + '/ownership';
    expect(
      (await admin.get(ownershipPath(person.customerId)).expect(200)).body
        .applicable,
    ).toBe(false);
    await admin
      .put(ownershipPath(person.customerId))
      .set('Origin', origin)
      .send({ expectedRevision: null, snapshot: ownershipFixture() })
      .expect(422);
    await admin
      .post(docsPath(person.customerId))
      .set('Origin', origin)
      .field('kind', 'ownership')
      .attach('file', TEST_PNG, 'secret.png')
      .expect(422);
    const upload = await admin
      .post(docsPath(first.customerId))
      .set('Origin', origin)
      .field('kind', 'ownership')
      .attach('file', TEST_PNG, 'private-owner.png')
      .expect(201);
    const fileId = upload.body.documentFileId as string;
    expect(
      JSON.stringify(
        (await admin.get(docsPath(first.customerId)).expect(200)).body,
      ),
    ).not.toContain('private-owner.png');
    const evidence = await admin
      .post(ownershipPath(first.customerId) + '/evidence/reveal')
      .set('Origin', origin)
      .expect('Cache-Control', 'no-store')
      .expect(200);
    expect(evidence.body.items).toContainEqual({
      fileId,
      name: 'private-owner.png',
      state: 'available',
    });
    const snapshot = ownershipFixture();
    snapshot.evidence = [
      { fileId, partyIds: [snapshot.parties[0]!.id], relationshipIds: [] },
    ];
    await admin
      .put(ownershipPath(second.customerId))
      .set('Origin', origin)
      .send({ expectedRevision: null, snapshot })
      .expect(400);
    expect(
      (await admin.get(ownershipPath(second.customerId)).expect(200)).body
        .current,
    ).toBeNull();
    await admin
      .put(ownershipPath(first.customerId))
      .set('Origin', origin)
      .send({ expectedRevision: null, snapshot })
      .expect(200);
    const stored = await admin
      .post(ownershipPath(first.customerId) + '/revisions/1/reveal')
      .set('Origin', origin)
      .expect(200);
    expect(stored.body.files[0].fileId).toBe(fileId);
    await admin
      .post(docsPath(first.customerId) + '/' + fileId + '/download')
      .set('Origin', origin)
      .expect(200);
    await admin
      .post(docsPath(second.customerId) + '/' + fileId + '/download')
      .set('Origin', origin)
      .expect(404);
  });

  it('rolls ownership changes back and denies disclosure if its audit fails', async () => {
    const company = await createOwnershipCompany();
    const path = '/customers/' + company.customerId + '/ownership';
    const rejectOwnershipAudit = (
      action:
        | 'customer.ownership_details_viewed'
        | 'customer.ownership_revision_saved',
    ) =>
      source.query(
        "CREATE FUNCTION audit.reject_ownership_test() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic audit failure'; END; $$; CREATE TRIGGER trg_ownership_test_reject BEFORE INSERT ON audit.event FOR EACH ROW WHEN (NEW.action='" +
          action +
          "') EXECUTE FUNCTION audit.reject_ownership_test()",
      );
    const resetAudit = () =>
      source.query(
        'DROP TRIGGER trg_ownership_test_reject ON audit.event; DROP FUNCTION audit.reject_ownership_test()',
      );
    const body = { expectedRevision: null, snapshot: ownershipFixture() };
    await rejectOwnershipAudit('customer.ownership_revision_saved');
    try {
      await admin.put(path).set('Origin', origin).send(body).expect(500);
      expect((await admin.get(path).expect(200)).body.current).toBeNull();
    } finally {
      await resetAudit();
    }
    await admin.put(path).set('Origin', origin).send(body).expect(200);
    await rejectOwnershipAudit('customer.ownership_details_viewed');
    try {
      const result = await admin
        .post(path + '/revisions/1/reveal')
        .set('Origin', origin)
        .expect(500);
      expect(JSON.stringify(result.body)).not.toContain('Иван Приватный');
    } finally {
      await resetAudit();
    }
  });

  it('stores real files without a scanner and recovers an incomplete storage audit atomically', async () => {
    const company = await create({
        customerType: 'company',
        inn: '1234567890',
        companyName: 'ООО Файлы',
        kpp: '012345678',
        ogrn: '0123456789012',
        registrationPlace: 'Москва',
        legalAddress: 'Москва',
      }),
      zip = customerZip();
    const uploaded = (
      await admin
        .post(`/customers/${company.customerId}/documents`)
        .set('Origin', origin)
        .field('kind', 'charter')
        .attach('file', zip, 'original.zip')
        .expect(201)
    ).body as DocumentFileResponseDto;
    expect(uploaded.state).toBe('available');
    expect(uploaded).not.toHaveProperty('storageKey');
    await admin
      .post(
        `/customers/${company.customerId}/documents/${uploaded.documentFileId}/download`,
      )
      .set('Origin', origin)
      .expect(200);
    await source.query(
      `CREATE FUNCTION audit.reject_storage_test() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.action='customer.document_stored' THEN RAISE EXCEPTION 'synthetic audit failure'; END IF; RETURN NEW; END $$; CREATE TRIGGER trg_storage_test_reject BEFORE INSERT ON audit.event FOR EACH ROW EXECUTE FUNCTION audit.reject_storage_test()`,
    );
    let pending!: DocumentFileEntity;
    try {
      await admin
        .post(`/customers/${company.customerId}/documents`)
        .set('Origin', origin)
        .field('kind', 'charter')
        .attach('file', zip, 'retry.zip')
        .expect(500);
      pending = await source.manager.findOneByOrFail(DocumentFileEntity, {
        customerId: company.customerId,
        state: 'pending_storage',
      });
      await admin
        .post(
          `/customers/${company.customerId}/documents/${pending.documentFileId}/download`,
        )
        .set('Origin', origin)
        .expect(409);
      await app.get(DocumentReconciliationService).reconcile();
      const after = await source.manager.findOneByOrFail(DocumentFileEntity, {
        documentFileId: pending.documentFileId,
      });
      expect(after.state).toBe('pending_storage');
      expect(after.updatedAt.getTime()).toBeGreaterThan(
        pending.updatedAt.getTime(),
      );
    } finally {
      await source.query(
        'DROP TRIGGER trg_storage_test_reject ON audit.event; DROP FUNCTION audit.reject_storage_test()',
      );
    }
    const recovered = await admin
      .post(
        `/customers/${company.customerId}/documents/${pending.documentFileId}/finalize`,
      )
      .set('Origin', origin)
      .expect(201);
    expect(recovered.body.state).toBe('available');
    const personal = await create();
    await admin
      .post(`/customers/${personal.customerId}/documents`)
      .set('Origin', origin)
      .field('kind', 'consent')
      .attach('file', zip, 'signed.zip')
      .expect(400);
    const png = await admin
      .post(`/customers/${personal.customerId}/documents`)
      .set('Origin', origin)
      .field('kind', 'consent')
      .attach('file', TEST_PNG, 'signed.png')
      .expect(201);
    expect(png.body.state).toBe('available');
  });
  it('stores actual notes and wallet decisions while rejecting forged authors and premature verification', async () => {
    const customer = await create(),
      id = customer.customerId;
    await admin
      .post(`/customers/${id}/notes`)
      .set('Origin', origin)
      .send({ text: 'Реальная заметка', createdBy: 999 })
      .expect(400);
    await admin
      .post(`/customers/${id}/notes`)
      .set('Origin', origin)
      .send({ text: 'Реальная заметка' })
      .expect(201);
    const notes = await admin.get(`/customers/${id}/notes`).expect(200);
    expect(notes.body.items[0].text).toBe('Реальная заметка');
    expect(notes.body.items[0].authorDisplayName).toBeTruthy();
    const input = {
      network: 'ERC20',
      address: '0xAb00000000000000000000000000000000000001',
      label: 'Основной',
    };
    await admin
      .post(`/customers/${id}/wallets`)
      .set('Origin', origin)
      .send({ ...input, ownershipStatus: 'verified' })
      .expect(400);
    const wallet = (
      await admin
        .post(`/customers/${id}/wallets`)
        .set('Origin', origin)
        .send(input)
        .expect(201)
    ).body as CustomerWalletResponseDto;
    expect(wallet.ownershipStatus).toBe('pending');
    await regular
      .delete(`/customers/${id}/wallets/${wallet.customerWalletId}`)
      .set('Origin', origin)
      .send({ version: 1 })
      .expect(403);
    await admin
      .delete(`/customers/${id}/wallets/${wallet.customerWalletId}`)
      .set('Origin', origin)
      .send({ version: 2 })
      .expect(409);
    await admin
      .delete(`/customers/${id}/wallets/${wallet.customerWalletId}`)
      .set('Origin', origin)
      .send({ version: 1 })
      .expect(204);
    const wallets = await admin.get(`/customers/${id}/wallets`).expect(200);
    expect(wallets.body).toEqual([]);
    const activity = await admin.get(`/customers/${id}/activity`).expect(200);
    expect(
      activity.body.items.some(
        (row: { action: string }) => row.action === 'customer.wallet_deleted',
      ),
    ).toBe(true);
  });
  it('denies customer access during impersonation and never retries it as the real administrator', async () => {
    const target = await regular.get('/auth/me').expect(200);
    const start = await admin
      .post('/auth/impersonation')
      .set('Origin', origin)
      .send({ targetUserId: target.body.user.userId })
      .expect(200);
    const mode = start.body.user.impersonation.sessionUuid as string;
    await admin
      .get('/customers')
      .set('X-Impersonation-Context', mode)
      .expect(403);
    await admin
      .post('/customers')
      .set('Origin', origin)
      .set('X-Impersonation-Context', mode)
      .send(body())
      .expect(403);
    await admin
      .delete('/auth/impersonation')
      .set('Origin', origin)
      .set('X-Impersonation-Context', mode)
      .expect(204);
    await admin.get('/customers').expect(200);
  });
});

function totp(secret: string): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const char of secret.replace(/=+$/u, ''))
    bits += alphabet.indexOf(char).toString(2).padStart(5, '0');
  const key = Buffer.from(
      (bits.match(/.{8}/gu) ?? []).map((byte) => parseInt(byte, 2)),
    ),
    counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
  const digest = createHmac('sha1', key).update(counter).digest(),
    offset = digest[digest.length - 1]! & 15;
  return String((digest.readUInt32BE(offset) & 0x7fffffff) % 1000000).padStart(
    6,
    '0',
  );
}
