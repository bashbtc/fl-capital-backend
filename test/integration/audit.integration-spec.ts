import { randomUUID } from 'node:crypto';
import type { DataSource } from 'typeorm';
import {
  startPostgresTestContainer,
  type StartedTestDatabase,
} from '../database/postgres-test-container.js';
import { createTestDataSource } from '../database/test-data-source.js';
import { resetAuthDatabase } from '../database/reset-auth-database.js';
import { createTestUser } from '../fixtures/user.fixture.js';
import { UserEntity } from '../../src/users/entity/user.entity.js';
import { AuditEventEntity } from '../../src/audit/entity/audit-event.entity.js';
import { AuditEventRegistry } from '../../src/audit/audit-event.registry.js';
import { AuditRepository } from '../../src/audit/repository/audit.repository.js';
import { AuditWriter } from '../../src/audit/service/audit-writer.service.js';
import { AuditContextFactory } from '../../src/audit/service/audit-context.factory.js';
import { USER_AUDIT_DEFINITIONS } from '../../src/users/audit/user-audit.definitions.js';
import { UserActivityRepository } from '../../src/users/repository/user-activity.repository.js';

describe('transactional global audit', () => {
  let container: StartedTestDatabase;
  let source: DataSource;
  let actor: UserEntity;
  let target: UserEntity;
  const factory = new AuditContextFactory();
  const writer = new AuditWriter(
    new AuditEventRegistry(USER_AUDIT_DEFINITIONS),
    new AuditRepository(),
  );
  const event = () => ({
    action: 'user.profile_updated' as const,
    payloadVersion: 1 as const,
    resourceId: String(target.userId),
    details: { changedFields: ['firstName' as const] },
  });
  const context = () =>
    factory.fromUser(
      { userId: actor.userId, sessionUuid: randomUUID() },
      'transactional-audit-test',
    );
  beforeAll(async () => {
    container = await startPostgresTestContainer();
    source = createTestDataSource(container.getConnectionUri());
    await source.initialize();
    await source.runMigrations();
  });
  beforeEach(async () => {
    await resetAuthDatabase(source);
    actor = await createTestUser(source, { roleCode: 'administrator' });
    target = await createTestUser(source);
  });
  afterAll(async () => {
    await source?.destroy();
    await container?.stop();
  });

  it('commits the business change and independently attributable UUIDv7 event together', async () => {
    const trusted = context();
    await source.transaction(async (manager) => {
      await manager
        .getRepository(UserEntity)
        .update(target.userId, { firstName: 'Changed' });
      await writer.append(event(), trusted, manager);
    });
    expect(
      (
        await source
          .getRepository(UserEntity)
          .findOneByOrFail({ userId: target.userId })
      ).firstName,
    ).toBe('Changed');
    expect(await source.getRepository(AuditEventEntity).find()).toEqual([
      expect.objectContaining({
        action: 'user.profile_updated',
        payloadVersion: 1,
        actorKind: 'user',
        actorId: String(actor.userId),
        actorUserId: actor.userId,
        effectiveUserId: actor.userId,
        actorSessionUuid: trusted.sessionUuid,
        impersonationSessionUuid: null,
        resourceType: 'user',
        resourceId: String(target.userId),
        requestId: 'transactional-audit-test',
        occurredAt: expect.any(Date),
        details: { changedFields: ['firstName'] },
      }),
    ]);
  });

  it('rolls the fact back when the business transaction fails after the audit append', async () => {
    await expect(
      source.transaction(async (manager) => {
        await manager
          .getRepository(UserEntity)
          .update(target.userId, { firstName: 'Changed' });
        await writer.append(event(), context(), manager);
        throw new Error('business failed');
      }),
    ).rejects.toThrow('business failed');
    expect(await source.getRepository(AuditEventEntity).count()).toBe(0);
    expect(
      (
        await source
          .getRepository(UserEntity)
          .findOneByOrFail({ userId: target.userId })
      ).firstName,
    ).toBe(target.firstName);
  });

  it('rolls business state back when real PostgreSQL audit insertion fails', async () => {
    await source.query(`CREATE FUNCTION audit.reject_test_insert() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION 'Test audit insertion failure'; END; $$;
      CREATE TRIGGER reject_test_insert BEFORE INSERT ON audit.event FOR EACH ROW EXECUTE FUNCTION audit.reject_test_insert()`);
    try {
      await expect(
        source.transaction(async (manager) => {
          await manager
            .getRepository(UserEntity)
            .update(target.userId, { firstName: 'Changed' });
          await writer.append(event(), context(), manager);
        }),
      ).rejects.toThrow('Test audit insertion failure');
    } finally {
      await source.query(
        'DROP TRIGGER reject_test_insert ON audit.event; DROP FUNCTION audit.reject_test_insert()',
      );
    }
    expect(await source.getRepository(AuditEventEntity).count()).toBe(0);
    expect(
      (
        await source
          .getRepository(UserEntity)
          .findOneByOrFail({ userId: target.userId })
      ).firstName,
    ).toBe(target.firstName);
  });

  it('rejects inactive/global managers and keeps prior actor identity after soft deletion', async () => {
    await expect(
      writer.append(event(), context(), source.manager),
    ).rejects.toThrow('active business transaction');
    await source.transaction((manager) =>
      writer.append(event(), context(), manager),
    );
    await source.getRepository(UserEntity).softDelete(actor.userId);
    expect(
      (await source.getRepository(AuditEventEntity).find())[0],
    ).toMatchObject({
      actorUserId: actor.userId,
      effectiveUserId: actor.userId,
    });
  });

  it('scopes the timeline to the requested user resource and excludes retained hidden facts', async () => {
    const base = {
      action: 'user.created',
      payloadVersion: 1,
      actorKind: 'user' as const,
      actorId: String(actor.userId),
      actorUserId: actor.userId,
      effectiveUserId: actor.userId,
      resourceType: 'user',
      resourceId: String(target.userId),
      requestId: 'scope-test',
      details: { role: 'user' },
    };
    const repository = source.getRepository(AuditEventEntity);
    await repository.save([
      repository.create(base),
      repository.create({ ...base, resourceType: 'customer' }),
      repository.create({ ...base, resourceId: String(actor.userId) }),
      repository.create({ ...base, deletedAt: new Date() }),
    ]);
    const items = await new UserActivityRepository(source).findActivity(
      target.userId,
      null,
      100,
    );
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      source: 'audit',
      resourceType: 'user',
      resourceId: String(target.userId),
      actorUserId: actor.userId,
    });
  });
});
