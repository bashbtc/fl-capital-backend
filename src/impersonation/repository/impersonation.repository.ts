import { Injectable } from '@nestjs/common';
import { DataSource, IsNull, MoreThan, type EntityManager } from 'typeorm';
import { UserEntity } from '../../users/entity/user.entity.js';
import { LoginSessionEntity } from '../../sessions/entity/login-session.entity.js';
import { RefreshTokenFamilyEntity } from '../../auth/entity/refresh-token-family.entity.js';
import { ImpersonationSessionEntity } from '../entity/impersonation-session.entity.js';

export interface LockedImpersonation {
  actor: UserEntity | null;
  target: UserEntity | null;
  session: LoginSessionEntity | null;
  family: RefreshTokenFamilyEntity | null;
  mode: ImpersonationSessionEntity | null;
}

@Injectable()
export class ImpersonationRepository {
  constructor(private readonly source: DataSource) {}

  pending(sessionUuid: string): Promise<ImpersonationSessionEntity | null> {
    return this.source
      .getRepository(ImpersonationSessionEntity)
      .findOneBy({ actorSessionUuid: sessionUuid, returnedAt: IsNull() });
  }

  withSession<T>(
    actorId: number,
    sessionUuid: string,
    targetId: number | undefined,
    run: (manager: EntityManager, locked: LockedImpersonation) => Promise<T>,
  ): Promise<T> {
    return this.source.transaction(async (manager) => {
      // Serialize mode changes before discovering and locking both accounts.
      await manager.query(
        'SELECT pg_advisory_xact_lock(hashtextextended($1, 41003))',
        [sessionUuid],
      );
      const modes = manager.getRepository(ImpersonationSessionEntity);
      const pending = await modes.findOneBy({
        actorSessionUuid: sessionUuid,
        returnedAt: IsNull(),
      });
      const effectiveId = pending?.targetUserId ?? targetId;
      const ids = [actorId, ...(effectiveId ? [effectiveId] : [])];
      // Lifecycle revalidation deliberately locks deleted accounts to terminate their pending mode.
      const users = await manager
        .getRepository(UserEntity)
        .createQueryBuilder('account')
        .withDeleted()
        .innerJoinAndSelect('account.role', 'role')
        .where('account.user_id IN (:...ids)', { ids })
        .orderBy('account.user_id', 'ASC')
        .setLock('pessimistic_write', undefined, ['account'])
        .getMany();
      const actor = users.find((user) => user.userId === actorId) ?? null;
      const target = users.find((user) => user.userId === effectiveId) ?? null;
      const sessionRepository = manager.getRepository(LoginSessionEntity);
      const candidate = await sessionRepository.findOneBy({
        sessionUuid,
        userId: actorId,
      });
      const family = candidate
        ? await manager.getRepository(RefreshTokenFamilyEntity).findOne({
            where: { refreshTokenFamilyId: candidate.refreshTokenFamilyId },
            lock: { mode: 'pessimistic_write' },
          })
        : null;
      const session = candidate
        ? await sessionRepository.findOne({
            where: {
              loginSessionId: candidate.loginSessionId,
              userId: actorId,
            },
            lock: { mode: 'pessimistic_write' },
          })
        : null;
      const mode = pending
        ? await modes.findOne({
            where: {
              impersonationSessionId: pending.impersonationSessionId,
            },
            lock: { mode: 'pessimistic_write' },
          })
        : null;
      return run(manager, { actor, target, session, family, mode });
    });
  }

  async create(
    manager: EntityManager,
    input: Pick<
      ImpersonationSessionEntity,
      | 'actorUserId'
      | 'targetUserId'
      | 'actorSessionUuid'
      | 'actorAuthVersion'
      | 'targetAuthVersion'
      | 'createdAt'
      | 'expiresAt'
    >,
  ): Promise<ImpersonationSessionEntity> {
    const repository = manager.getRepository(ImpersonationSessionEntity);
    return repository.save(
      repository.create({
        ...input,
        endedAt: null,
        endReason: null,
        returnedAt: null,
      }),
    );
  }

  async save(
    manager: EntityManager,
    mode: ImpersonationSessionEntity,
  ): Promise<void> {
    await manager.getRepository(ImpersonationSessionEntity).save(mode);
  }

  activeBatch(after?: string): Promise<ImpersonationSessionEntity[]> {
    return this.source.getRepository(ImpersonationSessionEntity).find({
      where: {
        endedAt: IsNull(),
        ...(after ? { impersonationSessionId: MoreThan(after) } : {}),
      },
      order: { impersonationSessionId: 'ASC' },
      take: 100,
    });
  }
}
