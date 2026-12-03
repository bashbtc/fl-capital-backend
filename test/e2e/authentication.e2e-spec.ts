import { createHmac, randomUUID } from 'node:crypto';
import { AuditEventEntity } from '../../src/audit/entity/audit-event.entity.js';
import { ImpersonationSessionEntity } from '../../src/impersonation/entity/impersonation-session.entity.js';
import { ImpersonationService } from '../../src/impersonation/service/impersonation.service.js';
import { readFile } from 'node:fs/promises';
import type { Server } from 'node:http';
import { resolve } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { MfaService, TokenService } from '@nestjs/authentication';
import request, { type Response } from 'supertest';
import { DataSource } from 'typeorm';
import { PasswordHasherService } from '../../src/auth/service/password-hasher.service.js';
import { MfaAuthenticatorEntity } from '../../src/auth/entity/mfa-authenticator.entity.js';
import { RefreshTokenFamilyEntity } from '../../src/auth/entity/refresh-token-family.entity.js';
import { LoginSessionEntity } from '../../src/sessions/entity/login-session.entity.js';
import { SessionRetentionRepository } from '../../src/sessions/repository/session-retention.repository.js';
import { SessionsService } from '../../src/sessions/service/sessions.service.js';
import { configureApp } from '../../src/configure-app.js';
import { UserEntity } from '../../src/users/entity/user.entity.js';
import { createTestUser } from '../fixtures/user.fixture.js';
import {
  startPostgresTestContainer,
  type StartedTestDatabase,
} from '../database/postgres-test-container.js';
import { resetAuthDatabase } from '../database/reset-auth-database.js';
import { createTestDataSource } from '../database/test-data-source.js';

const FRONTEND_ORIGIN = 'http://localhost:5173';
const USER_AGENT =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/140.0.0.0 Safari/537.36';
const PASSWORD = 'correct horse battery staple';
const NEW_PASSWORD = 'a new correct horse battery staple';
const TEST_ENVIRONMENT = {
  NODE_ENV: 'test',
  API_DOCS_ENABLED: 'true',
  DATABASE_SSL: 'false',
  DATABASE_SSL_REJECT_UNAUTHORIZED: 'true',
  FRONTEND_ORIGINS: FRONTEND_ORIGIN,
  AUTH_COOKIE_SECURE: 'false',
  AUTH_JWT_SECRET: 'e2e-only-jwt-secret-at-least-thirty-two-bytes',
  AUTH_JWT_ISSUER: 'flcapital-backend',
  AUTH_JWT_AUDIENCE: 'flcapital-backoffice',
  AUTH_ACCESS_TOKEN_SECONDS: '600',
  AUTH_REFRESH_TOKEN_SECONDS: '604800',
  AUTH_REFRESH_FAMILY_SECONDS: '2592000',
  AUTH_TEMPORARY_PASSWORD_SECONDS: '86400',
  AUTH_SESSION_TOUCH_SECONDS: '300',
  AUTH_SESSION_RETENTION_DAYS: '90',
  AUTH_CLEANUP_INTERVAL_SECONDS: '86400',
  AUTH_MFA_ENCRYPTION_KEYS:
    'e2e-only-mfa-encryption-key-at-least-thirty-two-bytes',
  AUTH_MFA_ISSUER: 'FL Capital',
  AUTH_MFA_WINDOW: '1',
  AUTH_MFA_MAX_ATTEMPTS: '5',
  AUTH_MFA_LOCKOUT_SECONDS: '900',
  TRUST_PROXY: 'false',
  GEOIP_DATABASE_PATH: '',
  RATE_LIMIT_DEFAULT_PER_MINUTE: '10000',
  RATE_LIMIT_SIGN_IN_PER_MINUTE: '9998',
  RATE_LIMIT_REFRESH_PER_MINUTE: '9999',
  RATE_LIMIT_MFA_SETUP_PER_MINUTE: '9997',
  LOG_LEVEL: 'silent',
} as const;

describe('authentication HTTP API', () => {
  let app: INestApplication;
  let server: Server;
  let database: StartedTestDatabase;
  let dataSource: DataSource;
  let passwords: PasswordHasherService;
  let mfa: MfaService;
  let tokenService: TokenService;
  let sessionsService: SessionsService;
  const mfaCredentials = new Map<string, { userId: number; secret: string }>();
  const originalEnvironment = new Map<string, string | undefined>();

  beforeAll(async () => {
    database = await startPostgresTestContainer();

    for (const [key, value] of Object.entries({
      ...TEST_ENVIRONMENT,
      DATABASE_URL: database.getConnectionUri(),
    })) {
      originalEnvironment.set(key, process.env[key]);
      process.env[key] = value;
    }

    const migrationSource = createTestDataSource(database.getConnectionUri());
    await migrationSource.initialize();
    await migrationSource.runMigrations();
    await migrationSource.destroy();

    // ConfigModule reads the process environment as AppModule is evaluated.
    const { AppModule } = await import('../../src/app.module.js');
    const testingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = testingModule.createNestApplication({ logger: false });
    configureApp(app);
    await app.init();
    server = app.getHttpServer() as Server;
    dataSource = app.get(DataSource);
    passwords = app.get(PasswordHasherService);
    mfa = app.get(MfaService);
    tokenService = app.get(TokenService);
    sessionsService = app.get(SessionsService);
  });

  afterAll(async () => {
    await app?.close();
    await database?.stop();

    for (const [key, value] of originalEnvironment) {
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
  });

  beforeEach(async () => {
    await resetAuthDatabase(dataSource);
    mfaCredentials.clear();
  });

  it('signs in with host-only HttpOnly cookies and exposes the active session', async () => {
    const user = await seedUser();
    const response = await signIn(user.email, PASSWORD);

    expect(response.status).toBe(200);
    expect(response.headers['x-ratelimit-limit']).toBe('9998');
    expect(response.body).toEqual({
      user: expect.objectContaining({
        userId: user.userId,
        email: user.email,
        role: expect.objectContaining({ code: 'user' }),
        sessionUuid: expect.any(String),
        mfaEnrollmentRequired: false,
      }),
    });
    expect(response.body).not.toHaveProperty('accessToken');
    expect(response.body).not.toHaveProperty('refreshToken');
    expect(response.headers['cache-control']).toBe('no-store');

    const setCookies = responseCookies(response);
    expectUsableCookie(setCookies, 'flcapital_access');
    expectUsableCookie(setCookies, 'flcapital_refresh');

    const cookie = cookieHeader(setCookies);
    const current = await request(server).get('/auth/me').set('Cookie', cookie);
    expect(current.status).toBe(200);
    expect(current.body.user.email).toBe(user.email);

    const sessions = await request(server)
      .get('/sessions')
      .set('Cookie', cookie);
    expect(sessions.status).toBe(200);
    expect(sessions.body).toEqual([
      expect.objectContaining({
        current: true,
        ipAddress: '127.0.0.1',
        authenticationMethods: ['pwd', 'mfa'],
        client: expect.objectContaining({ browser: 'Chrome 140.0.0.0' }),
      }),
    ]);
  });

  it('does not disclose which credential failed and ignores bearer tokens', async () => {
    const active = await seedUser();
    const disabled = await seedUser({
      email: 'disabled@example.com',
      status: 'disabled',
    });
    const valid = await signIn(active.email, PASSWORD);
    const accessToken = cookieValue(responseCookies(valid), 'flcapital_access');

    const [wrongPassword, unknownUser, disabledUser] = await Promise.all([
      signIn(active.email, 'wrong password'),
      signIn('unknown@example.com', PASSWORD),
      signIn(disabled.email, PASSWORD),
    ]);

    for (const response of [wrongPassword, unknownUser, disabledUser]) {
      expect(response.status).toBe(401);
      expect(response.body.errorCode).toBe('invalid_credentials');
      expect(response.body).not.toHaveProperty('message');
      expect(response.headers['set-cookie']).toBeUndefined();
    }

    const bearerOnly = await request(server)
      .get('/auth/me')
      .set('Authorization', `Bearer ${accessToken}`);
    expect(bearerOnly.status).toBe(401);
  });

  it('rejects every existing credential after the account is soft-deleted', async () => {
    const user = await seedUser();
    const signedIn = await signIn(user.email, PASSWORD);
    const cookies = responseCookies(signedIn);

    await dataSource
      .getRepository(UserEntity)
      .softDelete({ userId: user.userId });

    expect(
      (
        await request(server)
          .get('/auth/me')
          .set('Cookie', cookieHeader(cookies))
      ).status,
    ).toBe(401);
    expect(
      (
        await post('/auth/refresh').set(
          'Cookie',
          cookiePair(cookies, 'flcapital_refresh'),
        )
      ).status,
    ).toBe(401);
    expect((await signIn(user.email, PASSWORD)).status).toBe(401);
  });

  it('records and paginates owned access and refresh activity', async () => {
    const user = await seedUser();
    const signedIn = await signIn(user.email, PASSWORD);
    const sessionUuid = signedIn.body.user.sessionUuid as string;
    const initialCookies = responseCookies(signedIn);
    const accessUserAgent =
      'Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0';
    const refreshUserAgent =
      'Mozilla/5.0 (Linux; Android 16) AppleWebKit/537.36 Chrome/140.0.0.0 Mobile Safari/537.36';

    const access = await request(server)
      .get('/auth/me')
      .set('User-Agent', accessUserAgent)
      .set('Cookie', cookieHeader(initialCookies));
    expect(access.status).toBe(200);

    const refreshed = await post('/auth/refresh')
      .set('User-Agent', refreshUserAgent)
      .set('Cookie', cookiePair(initialCookies, 'flcapital_refresh'));
    expect(refreshed.status).toBe(200);
    expect(refreshed.headers['x-ratelimit-limit']).toBe('9999');
    const currentCookies = responseCookies(refreshed);

    const firstPage = await request(server)
      .get(`/sessions/${sessionUuid}/activity`)
      .query({ limit: 2 })
      .set('User-Agent', refreshUserAgent)
      .set('Cookie', cookieHeader(currentCookies));
    expect(firstPage.status).toBe(200);
    expect(firstPage.body.items).toHaveLength(2);
    expect(
      firstPage.body.items.map(
        (entry: { activityType: string }) => entry.activityType,
      ),
    ).toEqual(['refresh', 'access']);
    expect(firstPage.body.nextCursor).toEqual(expect.any(String));

    const secondPage = await request(server)
      .get(`/sessions/${sessionUuid}/activity`)
      .query({ cursor: firstPage.body.nextCursor, limit: 2 })
      .set('User-Agent', refreshUserAgent)
      .set('Cookie', cookieHeader(currentCookies));
    expect(secondPage.status).toBe(200);
    expect(secondPage.body).toEqual({
      items: [expect.objectContaining({ activityType: 'sign_in' })],
      nextCursor: null,
    });

    const other = await seedUser({ email: 'other@example.com' });
    const otherCookies = responseCookies(await signIn(other.email, PASSWORD));
    const forbidden = await request(server)
      .get(`/sessions/${sessionUuid}/activity`)
      .set('User-Agent', USER_AGENT)
      .set('Cookie', cookieHeader(otherCookies));
    expect(forbidden.status).toBe(404);
  });

  it('rotates refresh tokens and revokes the whole session on reuse', async () => {
    const user = await seedUser();
    const signedIn = await signIn(user.email, PASSWORD);
    const originalCookies = responseCookies(signedIn);
    const originalRefresh = cookiePair(originalCookies, 'flcapital_refresh');

    const refreshed = await post('/auth/refresh').set(
      'Cookie',
      originalRefresh,
    );
    expect(refreshed.status).toBe(200);
    const rotatedCookies = responseCookies(refreshed);
    expect(cookieValue(rotatedCookies, 'flcapital_refresh')).not.toBe(
      cookieValue(originalCookies, 'flcapital_refresh'),
    );

    const reuse = await post('/auth/refresh').set('Cookie', originalRefresh);
    expect(reuse.status).toBe(401);

    const afterReuse = await request(server)
      .get('/auth/me')
      .set('Cookie', cookieHeader(rotatedCookies));
    expect(afterReuse.status).toBe(401);

    const sessions = await dataSource.getRepository(LoginSessionEntity).find();
    expect(sessions).toHaveLength(1);
    expect(sessions[0]?.revokeReason).toBe('token_revoked');
  });

  it('changes a password and invalidates every credential for the account', async () => {
    const user = await seedUser();
    const first = await signIn(user.email, PASSWORD);
    const second = await signIn(user.email, PASSWORD);

    const changed = await post('/auth/password/change')
      .set('Cookie', cookieHeader(responseCookies(first)))
      .send({ currentPassword: PASSWORD, newPassword: NEW_PASSWORD });
    expect(changed.status).toBe(204);
    expect(responseCookies(changed)).toHaveLength(2);

    expect(
      (
        await request(server)
          .get('/auth/me')
          .set('Cookie', cookieHeader(responseCookies(second)))
      ).status,
    ).toBe(401);
    expect((await signIn(user.email, PASSWORD)).status).toBe(401);
    expect((await signIn(user.email, NEW_PASSWORD)).status).toBe(200);
  });

  it('supports administrator provisioning and temporary-password completion', async () => {
    const administrator = await seedUser({
      email: 'administrator@example.com',
      roleCode: 'administrator',
    });
    const ordinary = await seedUser({ email: 'ordinary@example.com' });
    const ordinaryCookies = responseCookies(
      await signIn(ordinary.email, PASSWORD),
    );

    const forbidden = await Promise.all([
      post('/users')
        .set('Cookie', cookieHeader(ordinaryCookies))
        .send({ email: 'new@example.com', roleCode: 'user' }),
      post(`/users/${administrator.userId}/reset-password`).set(
        'Cookie',
        cookieHeader(ordinaryCookies),
      ),
      post(`/users/${administrator.userId}/reset-mfa`).set(
        'Cookie',
        cookieHeader(ordinaryCookies),
      ),
    ]);
    expect(forbidden.map((response) => response.status)).toEqual([
      403, 403, 403,
    ]);

    const adminCookies = responseCookies(
      await signIn(administrator.email, PASSWORD),
    );
    const resetPassword = await post(
      `/users/${ordinary.userId}/reset-password`,
    ).set('Cookie', cookieHeader(adminCookies));
    expect(resetPassword.status).toBe(201);
    expect(resetPassword.body).toEqual({
      userId: ordinary.userId,
      temporaryPassword: expect.any(String),
      temporaryPasswordExpiresAt: expect.any(String),
    });
    expect(
      (
        await request(server)
          .get('/auth/me')
          .set('Cookie', cookieHeader(ordinaryCookies))
      ).status,
    ).toBe(401);
    expect((await signIn(ordinary.email, PASSWORD)).status).toBe(401);
    const completedReset = await post('/auth/password/complete').send({
      email: ordinary.email,
      temporaryPassword: resetPassword.body.temporaryPassword,
      newPassword: NEW_PASSWORD,
    });
    expect(completedReset.status).toBe(204);
    expect((await signIn(ordinary.email, NEW_PASSWORD)).status).toBe(200);

    const provisioned = await post('/users')
      .set('Cookie', cookieHeader(adminCookies))
      .send({
        firstName: 'Новый',
        middleName: 'Тестовый',
        lastName: 'Пользователь',
        email: 'NEW@Example.com',
        roleCode: 'user',
      });
    expect(provisioned.status).toBe(201);
    expect(provisioned.body).toEqual({
      user: expect.objectContaining({
        email: 'new@example.com',
        role: 'user',
        mustChangePassword: true,
      }),
      temporaryPassword: expect.any(String),
      temporaryPasswordExpiresAt: expect.any(String),
    });

    const mustChange = await signIn(
      'new@example.com',
      provisioned.body.temporaryPassword as string,
    );
    expect(mustChange.status).toBe(409);
    expect(mustChange.body.errorCode).toBe('password_change_required');

    const unchanged = await post('/auth/password/complete').send({
      email: 'new@example.com',
      temporaryPassword: provisioned.body.temporaryPassword,
      newPassword: provisioned.body.temporaryPassword,
    });
    expect(unchanged.status).toBe(409);

    const completed = await post('/auth/password/complete').send({
      email: 'new@example.com',
      temporaryPassword: provisioned.body.temporaryPassword,
      newPassword: NEW_PASSWORD,
    });
    expect(completed.status).toBe(204);
    const enrollmentSignIn = await signIn('new@example.com', NEW_PASSWORD);
    expect(enrollmentSignIn.status).toBe(200);
    expect(enrollmentSignIn.body.user.mfaEnrollmentRequired).toBe(true);
    expectUsableCookie(responseCookies(enrollmentSignIn), 'flcapital_access');
    expectClearedCookie(responseCookies(enrollmentSignIn), 'flcapital_refresh');
  });

  it('manages the user directory, profile, access state, sessions, and audit timeline', async () => {
    const administrator = await seedUser({
      email: 'directory-admin@example.com',
      roleCode: 'administrator',
    });
    const target = await seedUser({
      firstName: 'Борис',
      middleName: 'Сергеевич',
      lastName: 'Петров',
      email: 'directory-user@example.com',
    });
    const adminCookies = responseCookies(
      await signIn(administrator.email, PASSWORD),
    );
    const targetCookies = responseCookies(await signIn(target.email, PASSWORD));
    const adminCookie = cookieHeader(adminCookies);

    const directory = await request(server)
      .get('/users')
      .query({ q: String(target.userId), role: 'user', page: 1, pageSize: 10 })
      .set('Cookie', adminCookie);
    expect(directory.status).toBe(200);
    expect(directory.body).toMatchObject({ total: 1, page: 1, pages: 1 });
    expect(directory.body.items).toEqual([
      expect.objectContaining({
        userId: target.userId,
        firstName: 'Борис',
        middleName: 'Сергеевич',
        lastName: 'Петров',
        status: 'active',
        mfaState: 'enrolled',
      }),
    ]);

    const current = directory.body.items[0] as { updatedAt: string };
    const updated = await request(server)
      .patch(`/users/${target.userId}`)
      .set('Origin', FRONTEND_ORIGIN)
      .set('Cookie', adminCookie)
      .send({
        firstName: ' Борис ',
        middleName: ' Сергеевич ',
        lastName: ' Обновлённый ',
        email: 'directory-user@example.com',
        roleCode: 'user',
        expectedUpdatedAt: current.updatedAt,
      });
    expect(updated.status).toBe(200);
    expect(updated.body).toMatchObject({
      userId: target.userId,
      lastName: 'Обновлённый',
      email: 'directory-user@example.com',
    });

    const blocked = await post(`/users/${target.userId}/block`)
      .set('Cookie', adminCookie)
      .send({ reason: 'Сотрудник временно отстранён от работы' });
    expect(blocked.status).toBe(200);
    expect(blocked.body.status).toBe('blocked');
    expect(
      (
        await request(server)
          .get('/auth/me')
          .set('Cookie', cookieHeader(targetCookies))
      ).status,
    ).toBe(401);

    const sessions = await request(server)
      .get(`/users/${target.userId}/sessions`)
      .query({ state: 'ended' })
      .set('Cookie', adminCookie);
    expect(sessions.status).toBe(200);
    expect(sessions.body.items).toEqual([
      expect.objectContaining({
        state: 'ended',
        revokeReason: 'account_disabled',
      }),
    ]);

    const activity = await request(server)
      .get(`/users/${target.userId}/activity`)
      .set('Cookie', adminCookie);
    expect(activity.status).toBe(200);
    expect(
      activity.body.items.map((item: { type: string }) => item.type),
    ).toEqual(expect.arrayContaining(['user.profile_updated', 'user.blocked']));

    const unblocked = await post(`/users/${target.userId}/unblock`)
      .set('Cookie', adminCookie)
      .send({ reason: 'Доступ согласован ответственным руководителем' });
    expect(unblocked.status).toBe(200);
    expect(unblocked.body.status).toBe('active');
    expect((await signIn('directory-user@example.com', PASSWORD)).status).toBe(
      200,
    );
  });

  it('binds audit actor/session/request to the backend and rejects client identity overrides', async () => {
    const administrator = await seedUser({ roleCode: 'administrator' });
    const target = await seedUser();
    const adminCookie = cookieHeader(
      responseCookies(await signIn(administrator.email, PASSWORD)),
    );
    const blocked = await post(`/users/${target.userId}/block`)
      .set('Cookie', adminCookie)
      .set('X-Request-Id', 'caller-supplied-correlation')
      .send({ reason: 'Reviewed access suspension' });
    expect(blocked.status).toBe(200);
    const events = await dataSource.getRepository(AuditEventEntity).find({
      where: { resourceType: 'user', resourceId: String(target.userId) },
    });
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      action: 'user.blocked',
      payloadVersion: 1,
      actorKind: 'user',
      actorUserId: administrator.userId,
      actorId: String(administrator.userId),
      effectiveUserId: administrator.userId,
      impersonationSessionUuid: null,
      reason: 'Reviewed access suspension',
      details: {},
    });
    expect(events[0]!.requestId).toMatch(/^[0-9a-f-]{36}$/u);
    expect(events[0]!.requestId).not.toBe('caller-supplied-correlation');
    const forged = await post(`/users/${target.userId}/reset-mfa`)
      .set('Cookie', adminCookie)
      .send({
        reason: 'Reviewed MFA reset request',
        actorUserId: target.userId,
        effectiveUserId: target.userId,
      });
    expect(forged.status).toBe(400);
    expect(
      await dataSource
        .getRepository(AuditEventEntity)
        .count({ where: { resourceId: String(target.userId) } }),
    ).toBe(1);
  });

  it('denies every user-administration route to anonymous and ordinary accounts without mutations', async () => {
    const admin = await seedUser({
      roleCode: 'administrator',
      email: 'matrix-admin@example.com',
    });
    const ordinary = await seedUser({ email: 'matrix-user@example.com' });
    const cookies = cookieHeader(
      responseCookies(await signIn(ordinary.email, PASSWORD)),
    );
    const sessionUuid = randomUUID();
    const routes: Array<['get' | 'post' | 'patch' | 'delete', string]> = [
      ['get', '/users'],
      ['post', '/users'],
      ['get', `/users/${admin.userId}`],
      ['patch', `/users/${admin.userId}`],
      ['get', `/users/${admin.userId}/sessions`],
      ['get', `/users/${admin.userId}/activity`],
      ['get', `/users/${admin.userId}/sessions/${sessionUuid}/activity`],
      ['delete', `/users/${admin.userId}/sessions/${sessionUuid}`],
      ...['block', 'unblock', 'reset-password', 'reset-mfa'].map(
        (action) =>
          ['post', `/users/${admin.userId}/${action}`] as ['post', string],
      ),
    ];
    for (const [method, path] of routes) {
      expect(
        (await request(server)[method](path).set('Origin', FRONTEND_ORIGIN))
          .status,
      ).toBe(401);
      expect(
        (
          await request(server)
            [method](path)
            .set('Origin', FRONTEND_ORIGIN)
            .set('Cookie', cookies)
        ).status,
      ).toBe(403);
    }
    expect(await dataSource.getRepository(UserEntity).count()).toBe(2);
    expect(
      await dataSource.query(
        `SELECT count(*)::integer AS count FROM audit.event`,
      ),
    ).toEqual([{ count: 0 }]);
  });

  it('validates names and reset reasons, rejects stale edits, and returns stable email conflicts', async () => {
    const admin = await seedUser({
      roleCode: 'administrator',
      email: 'validation-admin@example.com',
    });
    const target = await seedUser({ email: 'validation-user@example.com' });
    const cookies = cookieHeader(
      responseCookies(await signIn(admin.email, PASSWORD)),
    );
    const valid = {
      firstName: 'A',
      middleName: 'B',
      lastName: 'C',
      email: 'new@example.com',
      roleCode: 'user',
    };
    for (const key of ['firstName', 'middleName', 'lastName']) {
      for (const value of [undefined, '', ' ', 'x'.repeat(81)]) {
        expect(
          (
            await post('/users')
              .set('Cookie', cookies)
              .send({ ...valid, [key]: value })
          ).status,
        ).toBe(400);
      }
    }
    const duplicate = await post('/users')
      .set('Cookie', cookies)
      .send({ ...valid, email: target.email });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.errorCode).toBe('user_email_reserved');
    for (const action of ['block', 'unblock', 'reset-mfa']) {
      for (const reason of [
        undefined,
        '',
        'short',
        '        abc',
        '         ',
        'invalid\0reason',
      ])
        expect(
          (
            await post(`/users/${target.userId}/${action}`)
              .set('Cookie', cookies)
              .send({ reason })
          ).status,
        ).toBe(400);
    }
    const current = await request(server)
      .get(`/users/${target.userId}`)
      .set('Cookie', cookies);
    const edit = {
      ...valid,
      email: target.email,
      expectedUpdatedAt: current.body.updatedAt,
    };
    expect(
      (
        await request(server)
          .patch(`/users/${target.userId}`)
          .set('Origin', FRONTEND_ORIGIN)
          .set('Cookie', cookies)
          .send(edit)
      ).status,
    ).toBe(200);
    const stale = await request(server)
      .patch(`/users/${target.userId}`)
      .set('Origin', FRONTEND_ORIGIN)
      .set('Cookie', cookies)
      .send(edit);
    expect(stale.status).toBe(409);
    expect(stale.body.errorCode).toBe('user_profile_stale');
    for (const action of ['block', 'reset-password', 'reset-mfa'])
      expect(
        (
          await post(`/users/${admin.userId}/${action}`)
            .set('Cookie', cookies)
            .send({ reason: 'Reviewed reason' })
        ).status,
      ).toBe(403);
    const hostile = await request(server)
      .post(`/users/${target.userId}/block`)
      .set('Cookie', cookies)
      .set('Origin', 'https://untrusted.example')
      .send({ reason: 'Untrusted request' });
    expect(hostile.status).toBe(403);
  });

  it('lists and revokes individual sessions and can sign out all devices', async () => {
    const user = await seedUser();
    const firstCookies = responseCookies(await signIn(user.email, PASSWORD));
    const secondCookies = responseCookies(await signIn(user.email, PASSWORD));

    const listed = await request(server)
      .get('/sessions')
      .set('Cookie', cookieHeader(firstCookies));
    expect(listed.status).toBe(200);
    expect(listed.body).toHaveLength(2);
    const other = (listed.body as { id: string; current: boolean }[]).find(
      (session) => !session.current,
    );
    expect(other).toBeDefined();

    const revoked = await request(server)
      .delete(`/sessions/${other?.id}`)
      .set('Origin', FRONTEND_ORIGIN)
      .set('Cookie', cookieHeader(firstCookies));
    expect(revoked.status).toBe(204);
    await expect(
      dataSource.getRepository(LoginSessionEntity).findOneByOrFail({
        sessionUuid: other!.id,
      }),
    ).resolves.toMatchObject({
      revokedAt: expect.any(Date),
      deletedAt: null,
    });
    expect(
      (
        await request(server)
          .get('/auth/me')
          .set('Cookie', cookieHeader(secondCookies))
      ).status,
    ).toBe(401);
    expect(
      (
        await request(server)
          .get('/auth/me')
          .set('Cookie', cookieHeader(firstCookies))
      ).status,
    ).toBe(200);

    const thirdCookies = responseCookies(await signIn(user.email, PASSWORD));
    const signOutAll = await post('/auth/sign-out-all').set(
      'Cookie',
      cookieHeader(firstCookies),
    );
    expect(signOutAll.status).toBe(204);

    for (const cookies of [firstCookies, thirdCookies]) {
      expect(
        (
          await request(server)
            .get('/auth/me')
            .set('Cookie', cookieHeader(cookies))
        ).status,
      ).toBe(401);
    }
  });

  it('hides soft-deleted sessions and activity from user-facing endpoints', async () => {
    const user = await seedUser();
    const current = await signIn(user.email, PASSWORD);
    const historical = await signIn(user.email, PASSWORD);
    const historicalSessionUuid = historical.body.user.sessionUuid as string;
    const historicalSession = await dataSource
      .getRepository(LoginSessionEntity)
      .findOneByOrFail({ sessionUuid: historicalSessionUuid });
    const retainedSince = new Date(Date.now() - 86_400_000);
    await dataSource
      .getRepository(LoginSessionEntity)
      .update(
        { loginSessionId: historicalSession.loginSessionId },
        { revokedAt: retainedSince, revokeReason: 'user_sign_out' },
      );
    await dataSource
      .getRepository(RefreshTokenFamilyEntity)
      .update(
        { refreshTokenFamilyId: historicalSession.refreshTokenFamilyId },
        { revokedAt: retainedSince, revokeReason: 'user_sign_out' },
      );
    await expect(
      new SessionRetentionRepository(dataSource).softDeleteExpiredAggregates(
        0,
        100,
      ),
    ).resolves.toBe(1);

    const cookies = cookieHeader(responseCookies(current));
    const listed = await request(server)
      .get('/sessions')
      .set('Cookie', cookies);
    expect(listed.status).toBe(200);
    expect(listed.body).toHaveLength(1);
    expect(listed.body[0].id).toBe(current.body.user.sessionUuid);

    const activity = await request(server)
      .get(`/sessions/${historicalSessionUuid}/activity`)
      .set('Cookie', cookies);
    expect(activity.status).toBe(404);
  });

  it('restricts password-only sessions to mandatory TOTP enrollment', async () => {
    const user = await seedUser(
      { email: 'enrollment@example.com', roleCode: 'administrator' },
      false,
    );
    const enrollmentSignIn = await signIn(user.email, PASSWORD);
    expect(enrollmentSignIn.status).toBe(200);
    expect(enrollmentSignIn.body).toEqual({
      user: expect.objectContaining({
        userId: user.userId,
        mfaEnrollmentRequired: true,
      }),
    });
    expect(enrollmentSignIn.body.user).not.toHaveProperty(
      'authenticationMethods',
    );
    const initialCookies = responseCookies(enrollmentSignIn);
    expectUsableCookie(initialCookies, 'flcapital_access');
    expectClearedCookie(initialCookies, 'flcapital_refresh');

    const current = await request(server)
      .get('/auth/me')
      .set('Cookie', cookieHeader(initialCookies));
    expect(current.status).toBe(200);
    expect(current.body.user.mfaEnrollmentRequired).toBe(true);

    const forbiddenResponses = await Promise.all([
      request(server)
        .get('/sessions')
        .set('Cookie', cookieHeader(initialCookies)),
      post('/auth/sign-out-all').set('Cookie', cookieHeader(initialCookies)),
      post('/auth/password/change')
        .set('Cookie', cookieHeader(initialCookies))
        .send({ currentPassword: PASSWORD, newPassword: NEW_PASSWORD }),
      post('/users')
        .set('Cookie', cookieHeader(initialCookies))
        .send({ email: 'blocked@example.com', roleCode: 'user' }),
      post(`/users/${user.userId}/reset-password`).set(
        'Cookie',
        cookieHeader(initialCookies),
      ),
      post(`/users/${user.userId}/reset-mfa`).set(
        'Cookie',
        cookieHeader(initialCookies),
      ),
    ]);
    expect(forbiddenResponses.map((response) => response.status)).toEqual([
      403, 403, 403, 403, 403, 403,
    ]);

    const enrolled = await post('/auth/mfa/enroll').set(
      'Cookie',
      cookieHeader(initialCookies),
    );
    expect(enrolled.status).toBe(201);
    expect(enrolled.headers['x-ratelimit-limit']).toBe('9997');
    expect(enrolled.body.uri).toMatch(/^otpauth:\/\/totp\//);

    const secret = enrolled.body.secret as string;
    const confirmed = await post('/auth/mfa/confirm')
      .set('Cookie', cookieHeader(initialCookies))
      .send({ code: totp(secret, -1) });
    expect(confirmed.status).toBe(204);
    expect(responseCookies(confirmed)).toHaveLength(2);

    const invalidated = await request(server)
      .get('/auth/me')
      .set('Cookie', cookieHeader(initialCookies));
    expect(invalidated.status).toBe(401);

    const missingCode = await signIn(user.email, PASSWORD, null);
    expect(missingCode.status).toBe(401);
    expect(missingCode.body.errorCode).toBe('mfa_required');

    mfaCredentials.set(user.email, { userId: user.userId, secret });
    const mfaSignIn = await signIn(user.email, PASSWORD);
    expect(mfaSignIn.status).toBe(200);
    const mfaCookies = responseCookies(mfaSignIn);
    const sessions = await request(server)
      .get('/sessions')
      .set('Cookie', cookieHeader(mfaCookies));
    expect(sessions.status).toBe(200);
    expect(sessions.body[0].authenticationMethods).toEqual(['pwd', 'mfa']);
    expect((await request(server).delete('/auth/mfa')).status).toBe(404);
  });

  it('revokes an enrollment session during idempotent sign-out', async () => {
    const user = await seedUser({ email: 'signout@example.com' }, false);
    const signedIn = await signIn(user.email, PASSWORD);
    const cookies = responseCookies(signedIn);
    const sessionUuid = signedIn.body.user.sessionUuid as string;

    const signedOut = await post('/auth/sign-out').set(
      'Cookie',
      cookieHeader(cookies),
    );
    expect(signedOut.status).toBe(204);
    await expect(
      dataSource.getRepository(LoginSessionEntity).findOneByOrFail({
        sessionUuid,
      }),
    ).resolves.toMatchObject({
      revokedAt: expect.any(Date),
      revokeReason: 'user_sign_out',
    });
    expect(
      (
        await request(server)
          .get('/auth/me')
          .set('Cookie', cookieHeader(cookies))
      ).status,
    ).toBe(401);
  });

  it('rejects and revokes a legacy password-only refresh credential', async () => {
    const user = await seedUser({ email: 'legacy@example.com' }, false);
    const sessionUuid = randomUUID();
    const issued = await tokenService.issue(String(user.userId), {
      method: 'password',
      claims: {
        sid: sessionUuid,
        ver: user.authVersion,
        amr: ['pwd'],
        auth_time: Math.floor(Date.now() / 1000),
      },
    });
    if (!('refreshToken' in issued)) {
      throw new Error('Test authentication module must issue refresh tokens');
    }
    await sessionsService.create(sessionUuid, user, ['pwd'], {
      ipAddress: '127.0.0.1',
      userAgent: USER_AGENT,
    });

    const refreshed = await post('/auth/refresh').set(
      'Cookie',
      `flcapital_refresh=${issued.refreshToken}`,
    );
    expect(refreshed.status).toBe(401);
    expect(refreshed.body.errorCode).toBe('mfa_enrollment_required');
    expectClearedCookie(responseCookies(refreshed), 'flcapital_access');
    expectClearedCookie(responseCookies(refreshed), 'flcapital_refresh');
    await expect(
      dataSource.getRepository(LoginSessionEntity).findOneByOrFail({
        sessionUuid,
      }),
    ).resolves.toMatchObject({
      revokedAt: expect.any(Date),
      revokeReason: 'token_revoked',
    });
  });

  it('forces enrollment again after an administrator resets MFA', async () => {
    const administrator = await seedUser({
      email: 'reset-admin@example.com',
      roleCode: 'administrator',
    });
    const user = await seedUser({ email: 'reset-user@example.com' });
    const userSignIn = await signIn(user.email, PASSWORD);
    const adminSignIn = await signIn(administrator.email, PASSWORD);

    const reset = await post(`/users/${user.userId}/reset-mfa`)
      .set('Cookie', cookieHeader(responseCookies(adminSignIn)))
      .send({ reason: 'Проверка повторной регистрации MFA' });
    expect(reset.status).toBe(204);
    expect(
      (
        await request(server)
          .get('/auth/me')
          .set('Cookie', cookieHeader(responseCookies(userSignIn)))
      ).status,
    ).toBe(401);

    mfaCredentials.delete(user.email);
    const enrollment = await signIn(user.email, PASSWORD);
    expect(enrollment.status).toBe(200);
    expect(enrollment.body.user.mfaEnrollmentRequired).toBe(true);
  });

  it('enforces validation, CORS, CSRF, and baseline security headers', async () => {
    const invalid = await post('/auth/sign-in').send({
      email: 'not-an-email',
      password: PASSWORD,
      unexpected: true,
    });
    expect(invalid.status).toBe(400);

    const hostile = await request(server)
      .post('/auth/sign-in')
      .set('Origin', 'https://attacker.example')
      .set('Sec-Fetch-Site', 'cross-site')
      .send({ email: 'any@example.com', password: PASSWORD });
    expect(hostile.status).toBe(403);
    expect(hostile.headers['access-control-allow-origin']).toBeUndefined();
    expect(hostile.headers['x-content-type-options']).toBe('nosniff');

    const preflight = await request(server)
      .options('/auth/sign-in')
      .set('Origin', FRONTEND_ORIGIN)
      .set('Access-Control-Request-Method', 'POST')
      .set('Access-Control-Request-Headers', 'content-type');
    expect(preflight.status).toBe(204);
    expect(preflight.headers['access-control-allow-origin']).toBe(
      FRONTEND_ORIGIN,
    );
    expect(preflight.headers['access-control-allow-credentials']).toBe('true');
  });

  it('serves the committed OpenAPI contract and documentation assets', async () => {
    const committed = JSON.parse(
      await readFile(resolve(process.cwd(), 'openapi.json'), 'utf8'),
    ) as object;
    const document = await request(server).get('/docs/openapi.json');

    expect(document.status).toBe(200);
    expect(document.body).toEqual(committed);

    const page = await request(server).get('/docs');
    expect(page.status).toBe(200);
    expect(page.headers['content-security-policy']).not.toContain(
      'upgrade-insecure-requests',
    );

    for (const asset of ['swagger-ui.css', 'swagger-ui-bundle.js']) {
      expect((await request(server).get(`/docs/${asset}`)).status).toBe(200);
    }
  });

  it('invalidates credentials from a refresh racing with administrator blocking', async () => {
    const admin = await seedUser({
      roleCode: 'administrator',
      email: 'race-admin@example.com',
    });
    const target = await seedUser({ email: 'race-user@example.com' });
    const adminCookies = cookieHeader(
      responseCookies(await signIn(admin.email, PASSWORD)),
    );
    const targetCookies = cookieHeader(
      responseCookies(await signIn(target.email, PASSWORD)),
    );
    const [blocked, refresh] = await Promise.all([
      post(`/users/${target.userId}/block`)
        .set('Cookie', adminCookies)
        .send({ reason: 'Concurrent reviewed suspension' }),
      post('/auth/refresh').set('Cookie', targetCookies),
    ]);
    expect(blocked.status).toBe(200);
    expect([200, 401]).toContain(refresh.status);
    const latestCookies =
      refresh.status === 200
        ? cookieHeader(responseCookies(refresh))
        : targetCookies;
    expect(
      (await request(server).get('/auth/me').set('Cookie', latestCookies))
        .status,
    ).toBe(401);
    expect(
      (await post('/auth/refresh').set('Cookie', latestCookies)).status,
    ).toBe(401);
    expect(
      (await post('/auth/refresh').set('Cookie', targetCookies)).status,
    ).toBe(401);
  });

  it('impersonates a regular user without a reason or extra TOTP and attributes start/action/end in both profiles', async () => {
    const administrator = await seedUser({ roleCode: 'administrator' });
    const target = await seedUser();
    const cookies = cookieHeader(
      responseCookies(await signIn(administrator.email, PASSWORD)),
    );
    const original = await request(server)
      .get('/auth/me')
      .set('Cookie', cookies);
    expect(original.headers['cache-control']).toBe('no-store');
    const started = await post('/auth/impersonation')
      .set('Cookie', cookies)
      .send({ targetUserId: target.userId });
    expect(started.status).toBe(200);
    expect(started.headers['cache-control']).toBe('no-store');
    expect(started.headers['set-cookie']).toBeUndefined();
    expect(started.body.user).toMatchObject({
      userId: target.userId,
      role: { code: 'user' },
      sessionUuid: original.body.user.sessionUuid,
      impersonation: {
        actorUserId: administrator.userId,
        targetUserId: target.userId,
        ended: false,
      },
    });
    const modeId = started.body.user.impersonation.sessionUuid;
    const mode = await dataSource
      .getRepository(ImpersonationSessionEntity)
      .findOneByOrFail({ impersonationSessionId: modeId });
    expect(
      mode.expiresAt.getTime() - mode.createdAt.getTime(),
    ).toBeLessThanOrEqual(900000);
    expect(
      (await request(server).get('/auth/me').set('Cookie', cookies)).body.user
        .userId,
    ).toBe(target.userId);
    expect(
      (await request(server).get('/sessions').set('Cookie', cookies)).status,
    ).toBe(200);
    expect(
      (
        await post('/auth/impersonation')
          .set('Cookie', cookies)
          .send({ targetUserId: target.userId })
      ).status,
    ).toBe(409);
    for (const path of [
      '/users',
      '/auth/password/change',
      '/auth/sign-out-all',
      '/auth/mfa/enroll',
    ])
      expect((await post(path).set('Cookie', cookies).send({})).status).toBe(
        403,
      );
    expect(
      (
        await request(server)
          .delete('/sessions/8a56ff84-62c8-4075-bad7-201b022a6991')
          .set('Origin', FRONTEND_ORIGIN)
          .set('Cookie', cookies)
      ).status,
    ).toBe(403);
    const refreshed = await post('/auth/refresh').set('Cookie', cookies);
    expect(refreshed.status).toBe(200);
    expect(refreshed.body.user.impersonation.sessionUuid).toBe(modeId);
    expect(refreshed.body.user.impersonation.expiresAt).toBe(
      started.body.user.impersonation.expiresAt,
    );
    const refreshedCookies = cookieHeader(responseCookies(refreshed));
    expect(
      (
        await request(server)
          .delete('/auth/impersonation')
          .set('Origin', FRONTEND_ORIGIN)
          .set('Cookie', refreshedCookies)
      ).status,
    ).toBe(204);
    expect(
      (
        await request(server)
          .delete('/auth/impersonation')
          .set('Origin', FRONTEND_ORIGIN)
          .set('Cookie', refreshedCookies)
      ).status,
    ).toBe(204);
    const returned = await request(server)
      .get('/auth/me')
      .set('Cookie', refreshedCookies);
    expect(returned.body.user).toMatchObject({
      userId: administrator.userId,
      sessionUuid: original.body.user.sessionUuid,
    });
    expect(returned.body.user.impersonation).toBeUndefined();
    const staleRead = await request(server)
      .get('/sessions')
      .set('Cookie', refreshedCookies)
      .set('X-Impersonation-Context', modeId);
    expect(staleRead.status).toBe(409);
    expect(staleRead.body.errorCode).toBe('impersonation_context_changed');
    const events = await dataSource.getRepository(AuditEventEntity).find({
      where: { impersonationSessionUuid: modeId },
      order: { occurredAt: 'ASC', eventId: 'ASC' },
    });
    expect(events.map((event) => event.action)).toEqual([
      'impersonation.started',
      'session.listed',
      'impersonation.ended',
    ]);
    for (const event of events)
      expect(event).toMatchObject({
        actorKind: 'user',
        actorUserId: administrator.userId,
        effectiveUserId: target.userId,
        actorSessionUuid: original.body.user.sessionUuid,
        resourceId: String(target.userId),
      });
    for (const userId of [target.userId, administrator.userId]) {
      const history = await request(server)
        .get(`/users/${userId}/activity?limit=100`)
        .set('Cookie', refreshedCookies);
      expect(history.status).toBe(200);
      expect(
        history.body.items
          .filter(
            (item: { impersonationSessionUuid: string }) =>
              item.impersonationSessionUuid === modeId,
          )
          .map((item: { id: string }) => item.id)
          .sort(),
      ).toEqual(events.map((event) => `audit:${event.eventId}`).sort());
    }
  });

  it('rejects unauthorized targets, forged identities, cross-origin starts and session nesting', async () => {
    const administrator = await seedUser({ roleCode: 'administrator' });
    const target = await seedUser();
    const cookies = cookieHeader(
      responseCookies(await signIn(administrator.email, PASSWORD)),
    );
    expect(
      (await post('/auth/impersonation').send({ targetUserId: target.userId }))
        .status,
    ).toBe(401);
    const targetCookies = cookieHeader(
      responseCookies(await signIn(target.email, PASSWORD)),
    );
    expect(
      (
        await post('/auth/impersonation')
          .set('Cookie', targetCookies)
          .send({ targetUserId: administrator.userId })
      ).status,
    ).toBe(403);
    expect(
      (
        await request(server)
          .post('/auth/impersonation')
          .set('Origin', 'https://other.example')
          .set('Cookie', cookies)
          .send({ targetUserId: target.userId })
      ).status,
    ).toBe(403);
    expect(
      (
        await post('/auth/impersonation')
          .set('Cookie', cookies)
          .send({ targetUserId: target.userId, actorUserId: target.userId })
      ).status,
    ).toBe(400);
    for (const user of [
      administrator,
      await seedUser({ roleCode: 'administrator' }),
      await seedUser({ status: 'locked' }),
      await seedUser({
        mustChangePassword: true,
        temporaryPasswordExpiresAt: new Date(Date.now() + 60000),
      }),
    ])
      expect(
        (
          await post('/auth/impersonation')
            .set('Cookie', cookies)
            .send({ targetUserId: user.userId })
        ).status,
      ).toBe(403);
    expect(
      await dataSource.getRepository(ImpersonationSessionEntity).count(),
    ).toBe(0);
  });

  it('does not permit another login session to select or end an impersonation context', async () => {
    const administrator = await seedUser({ roleCode: 'administrator' });
    const target = await seedUser();
    const first = cookieHeader(
      responseCookies(await signIn(administrator.email, PASSWORD)),
    );
    const second = cookieHeader(
      responseCookies(await signIn(administrator.email, PASSWORD)),
    );
    const start = await post('/auth/impersonation')
      .set('Cookie', first)
      .send({ targetUserId: target.userId });
    expect(start.status).toBe(200);
    expect(
      (await request(server).get('/auth/me').set('Cookie', second)).body.user
        .userId,
    ).toBe(administrator.userId);
    expect(
      (
        await request(server)
          .delete('/auth/impersonation')
          .set('Origin', FRONTEND_ORIGIN)
          .set('Cookie', second)
      ).status,
    ).toBe(204);
    expect(
      (await request(server).get('/auth/me').set('Cookie', first)).body.user
        .userId,
    ).toBe(target.userId);
    expect(
      (
        await post('/auth/impersonation').set('Cookie', second).send({
          targetUserId: target.userId,
          sessionUuid: start.body.user.impersonation.sessionUuid,
        })
      ).status,
    ).toBe(400);
  });

  it('serializes concurrent starts and rolls back the mode when actual PostgreSQL audit insertion fails', async () => {
    const administrator = await seedUser({ roleCode: 'administrator' });
    const target = await seedUser();
    const cookies = cookieHeader(
      responseCookies(await signIn(administrator.email, PASSWORD)),
    );
    await dataSource.query(`CREATE FUNCTION audit.reject_impersonation_test() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'test audit insertion failure'; END; $$;
      CREATE TRIGGER reject_impersonation_test BEFORE INSERT ON audit.event FOR EACH ROW WHEN (NEW.action = 'impersonation.started') EXECUTE FUNCTION audit.reject_impersonation_test();`);
    try {
      expect(
        (
          await post('/auth/impersonation')
            .set('Cookie', cookies)
            .send({ targetUserId: target.userId })
        ).status,
      ).toBe(500);
      expect(
        await dataSource.getRepository(ImpersonationSessionEntity).count(),
      ).toBe(0);
      expect(await dataSource.getRepository(AuditEventEntity).count()).toBe(0);
    } finally {
      await dataSource.query(
        'DROP TRIGGER reject_impersonation_test ON audit.event; DROP FUNCTION audit.reject_impersonation_test()',
      );
    }
    const outcomes = await Promise.all(
      [1, 2].map(() =>
        post('/auth/impersonation')
          .set('Cookie', cookies)
          .send({ targetUserId: target.userId }),
      ),
    );
    expect(
      outcomes.map((result) => result.status).sort((a, b) => a - b),
    ).toEqual([200, 409]);
    expect(
      await dataSource.getRepository(ImpersonationSessionEntity).count(),
    ).toBe(1);
    expect(await dataSource.getRepository(AuditEventEntity).count()).toBe(1);
    await dataSource.query(`CREATE FUNCTION audit.reject_impersonation_test() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'test audit insertion failure'; END; $$;
      CREATE TRIGGER reject_impersonation_test BEFORE INSERT ON audit.event FOR EACH ROW WHEN (NEW.action IN ('session.listed', 'impersonation.ended')) EXECUTE FUNCTION audit.reject_impersonation_test();`);
    try {
      expect(
        (await request(server).get('/sessions').set('Cookie', cookies)).status,
      ).toBe(500);
      expect(
        (
          await request(server)
            .delete('/auth/impersonation')
            .set('Origin', FRONTEND_ORIGIN)
            .set('Cookie', cookies)
        ).status,
      ).toBe(500);
      const stillActive = await dataSource
        .getRepository(ImpersonationSessionEntity)
        .findOneByOrFail({ actorUserId: administrator.userId });
      expect(stillActive.endedAt).toBeNull();
      expect(stillActive.returnedAt).toBeNull();
      expect(await dataSource.getRepository(AuditEventEntity).count()).toBe(1);
    } finally {
      await dataSource.query(
        'DROP TRIGGER reject_impersonation_test ON audit.event; DROP FUNCTION audit.reject_impersonation_test()',
      );
    }
  });

  it('records expiry once and never silently regains administrator permissions', async () => {
    const administrator = await seedUser({ roleCode: 'administrator' });
    const target = await seedUser();
    const cookies = cookieHeader(
      responseCookies(await signIn(administrator.email, PASSWORD)),
    );
    const started = await post('/auth/impersonation')
      .set('Cookie', cookies)
      .send({ targetUserId: target.userId });
    expect(started.status).toBe(200);
    await dataSource.query(
      "UPDATE auth.impersonation_session SET created_at=now()-interval '16 minutes', expires_at=now()-interval '1 minute'",
    );
    for (let i = 0; i < 2; i++) {
      const denied = await request(server)
        .get('/sessions')
        .set('Cookie', cookies);
      expect(denied.status).toBe(409);
      expect(denied.body.errorCode).toBe('impersonation_inactive');
    }
    expect(
      (await request(server).get('/auth/me').set('Cookie', cookies)).body.user
        .impersonation.ended,
    ).toBe(true);
    expect(
      (await request(server).get('/users').set('Cookie', cookies)).status,
    ).toBe(409);
    const expired = await dataSource
      .getRepository(AuditEventEntity)
      .find({ where: { action: 'impersonation.expired' } });
    expect(expired).toHaveLength(1);
    expect(expired[0]).toMatchObject({
      actorKind: 'system',
      actorUserId: null,
      effectiveUserId: target.userId,
      details: { initiatingAdministratorId: administrator.userId },
    });
    expect(
      (
        await request(server)
          .delete('/auth/impersonation')
          .set('Origin', FRONTEND_ORIGIN)
          .set('Cookie', cookies)
      ).status,
    ).toBe(204);
    expect(
      (await request(server).get('/auth/me').set('Cookie', cookies)).body.user
        .userId,
    ).toBe(administrator.userId);
    const adminHistory = await request(server)
      .get(`/users/${administrator.userId}/activity?limit=100`)
      .set('Cookie', cookies);
    expect(
      adminHistory.body.items.some(
        (event: { type: string }) => event.type === 'impersonation.expired',
      ),
    ).toBe(true);
  });

  it.each([
    'target_blocked',
    'target_version',
    'actor_role',
    'actor_session',
  ] as const)(
    'revokes an impersonation when %s becomes ineligible',
    async (change) => {
      const administrator = await seedUser({ roleCode: 'administrator' });
      const target = await seedUser();
      const cookies = cookieHeader(
        responseCookies(await signIn(administrator.email, PASSWORD)),
      );
      expect(
        (
          await post('/auth/impersonation')
            .set('Cookie', cookies)
            .send({ targetUserId: target.userId })
        ).status,
      ).toBe(200);
      if (change === 'target_blocked')
        await dataSource
          .getRepository(UserEntity)
          .update(target.userId, { status: 'locked' });
      if (change === 'target_version')
        await dataSource
          .getRepository(UserEntity)
          .update(target.userId, { authVersion: target.authVersion + 1 });
      if (change === 'actor_role')
        await dataSource
          .getRepository(UserEntity)
          .update(administrator.userId, { roleId: target.roleId });
      if (change === 'actor_session')
        await dataSource
          .getRepository(LoginSessionEntity)
          .update(
            { userId: administrator.userId },
            { revokedAt: new Date(), revokeReason: 'account_disabled' },
          );
      await app.get(ImpersonationService).runCleanup();
      expect(
        (
          await dataSource
            .getRepository(ImpersonationSessionEntity)
            .findOneByOrFail({ actorUserId: administrator.userId })
        ).endReason,
      ).toBe('revoked');
      const events = await dataSource
        .getRepository(AuditEventEntity)
        .find({ where: { action: 'impersonation.revoked' } });
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({
        actorKind: 'system',
        actorUserId: null,
        effectiveUserId: target.userId,
        details: { initiatingAdministratorId: administrator.userId },
      });
      const denied = await request(server)
        .get('/sessions')
        .set('Cookie', cookies);
      expect([401, 409]).toContain(denied.status);
    },
  );

  it('signs out the actual administrator, ends the mode, and preserves the target user login', async () => {
    const administrator = await seedUser({ roleCode: 'administrator' });
    const target = await seedUser();
    const targetCookies = cookieHeader(
      responseCookies(await signIn(target.email, PASSWORD)),
    );
    const cookies = cookieHeader(
      responseCookies(await signIn(administrator.email, PASSWORD)),
    );
    expect(
      (
        await post('/auth/impersonation')
          .set('Cookie', cookies)
          .send({ targetUserId: target.userId })
      ).status,
    ).toBe(200);
    expect((await post('/auth/sign-out').set('Cookie', cookies)).status).toBe(
      204,
    );
    expect(
      (await request(server).get('/auth/me').set('Cookie', cookies)).status,
    ).toBe(401);
    expect(
      (await request(server).get('/auth/me').set('Cookie', targetCookies))
        .status,
    ).toBe(200);
    expect(
      (
        await dataSource
          .getRepository(ImpersonationSessionEntity)
          .findOneByOrFail({ actorUserId: administrator.userId })
      ).endReason,
    ).toBe('sign_out');
    expect(
      await dataSource
        .getRepository(AuditEventEntity)
        .count({ where: { action: 'impersonation.ended' } }),
    ).toBe(1);
  });

  async function seedUser(
    options: Parameters<typeof createTestUser>[1] = {},
    enrollMfa = true,
  ): Promise<UserEntity> {
    const user = await createTestUser(dataSource, {
      passwordHash: await passwords.hash(PASSWORD),
      ...options,
    });
    if (enrollMfa) {
      const enrollment = await mfa.enroll(String(user.userId), user.email);
      if (!(await mfa.confirm(String(user.userId), totp(enrollment.secret)))) {
        throw new Error('Could not prepare the test TOTP authenticator');
      }
      await dataSource
        .getRepository(MfaAuthenticatorEntity)
        .update({ userId: user.userId }, { lastUsedStep: null });
      mfaCredentials.set(user.email, {
        userId: user.userId,
        secret: enrollment.secret,
      });
    }
    return user;
  }

  function post(path: string) {
    return request(server).post(path).set('Origin', FRONTEND_ORIGIN);
  }

  async function signIn(
    email: string,
    password: string,
    totpCode?: string | null,
  ) {
    const credential = mfaCredentials.get(email.toLowerCase());
    const automatic = totpCode === undefined && credential !== undefined;
    if (automatic) {
      await dataSource
        .getRepository(MfaAuthenticatorEntity)
        .update({ userId: credential.userId }, { lastUsedStep: null });
    }
    const resolvedCode = automatic ? totp(credential.secret) : totpCode;
    const response = await post('/auth/sign-in')
      .set('User-Agent', USER_AGENT)
      .send({
        email,
        password,
        ...(resolvedCode ? { totpCode: resolvedCode } : {}),
      });
    return response;
  }
});

function responseCookies(response: Response): string[] {
  const value = response.headers['set-cookie'];
  return Array.isArray(value) ? value : value ? [value] : [];
}

function cookiePair(cookies: string[], name: string): string {
  const match = cookies.find((value) => value.startsWith(`${name}=`));
  if (!match) {
    throw new Error(`Response did not set ${name}`);
  }
  return match.split(';', 1)[0] as string;
}

function cookieValue(cookies: string[], name: string): string {
  return cookiePair(cookies, name).slice(name.length + 1);
}

function cookieHeader(cookies: string[]): string {
  return cookies.map((value) => value.split(';', 1)[0]).join('; ');
}

function expectUsableCookie(cookies: string[], name: string): void {
  const cookie = cookies.find((value) => value.startsWith(`${name}=`));
  expect(cookie).toBeDefined();
  expect(cookie).toContain('Path=/');
  expect(cookie).toContain('HttpOnly');
  expect(cookie).toContain('SameSite=Lax');
  expect(cookie).not.toContain('Domain=');
  expect(cookie).not.toContain('Secure');
  expect(cookie).toMatch(/Max-Age=\d+/);
  expect(cookie).not.toContain('Max-Age=0');
}

function expectClearedCookie(cookies: string[], name: string): void {
  const cookie = cookies.find((value) => value.startsWith(`${name}=`));
  expect(cookie).toBeDefined();
  expect(cookie).toContain('Path=/');
  expect(cookie).toContain('HttpOnly');
  expect(cookie).toContain('SameSite=Lax');
  expect(cookie).not.toContain('Domain=');
  expect(cookie).toContain('Expires=Thu, 01 Jan 1970');
}

function totp(secret: string, offset = 0): string {
  const step = Math.floor(Date.now() / 30_000) + offset;
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const digest = createHmac('sha1', decodeBase32(secret))
    .update(counter)
    .digest();
  const position = (digest.at(-1) ?? 0) & 0x0f;
  const binary = (digest.readUInt32BE(position) & 0x7fff_ffff) % 1_000_000;
  return String(binary).padStart(6, '0');
}

function decodeBase32(input: string): Buffer {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';

  for (const character of input.toUpperCase().replace(/=+$/, '')) {
    const value = alphabet.indexOf(character);
    if (value < 0) {
      throw new Error('Invalid base32 secret');
    }
    bits += value.toString(2).padStart(5, '0');
  }

  return Buffer.from(
    Array.from({ length: Math.floor(bits.length / 8) }, (_, index) =>
      Number.parseInt(bits.slice(index * 8, index * 8 + 8), 2),
    ),
  );
}
