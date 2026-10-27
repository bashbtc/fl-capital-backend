import { Injectable } from '@nestjs/common';
import { DataSource, In, IsNull, type EntityManager } from 'typeorm';
import { RefreshTokenFamilyEntity } from '../../auth/entity/refresh-token-family.entity.js';
import { RefreshTokenEntity } from '../../auth/entity/refresh-token.entity.js';
import { UserEntity } from '../../users/entity/user.entity.js';
import { LoginSessionActivityEntity } from '../entity/login-session-activity.entity.js';
import { LoginSessionEntity } from '../entity/login-session.entity.js';

const SESSION_RETENTION_LOCK_NAMESPACE = 41_002;
const SESSION_RETENTION_LOCK_KEY = 1;

interface RetentionCandidate {
  refresh_token_family_id: number;
  user_id: number;
}

@Injectable()
export class SessionRetentionRepository {
  constructor(private readonly dataSource: DataSource) {}

  softDeleteExpiredAggregates(
    retentionDays: number,
    batchSize: number,
  ): Promise<number> {
    return this.dataSource.transaction(async (manager) => {
      if (!(await this.acquireWorkerLock(manager))) {
        return 0;
      }

      const candidates = (await manager.query(
        `SELECT refresh_token_family_id, user_id
           FROM auth.refresh_token_family
          WHERE deleted_at IS NULL
            AND (
              revoked_at <
                transaction_timestamp() - make_interval(days => $1::integer)
              OR (
                revoked_at IS NULL
                AND expires_at <
                  transaction_timestamp() - make_interval(days => $1::integer)
              )
            )
          ORDER BY refresh_token_family_id
          LIMIT $2`,
        [retentionDays, batchSize],
      )) as RetentionCandidate[];
      const deletedAt = await this.transactionTimestamp(manager);
      let softDeleted = 0;

      for (const candidate of candidates) {
        if (
          await this.softDeleteCandidate(
            manager,
            candidate,
            retentionDays,
            deletedAt,
          )
        ) {
          softDeleted += 1;
        }
      }

      return softDeleted;
    });
  }

  private async acquireWorkerLock(manager: EntityManager): Promise<boolean> {
    const rows = (await manager.query(
      'SELECT pg_try_advisory_xact_lock($1, $2) AS acquired',
      [SESSION_RETENTION_LOCK_NAMESPACE, SESSION_RETENTION_LOCK_KEY],
    )) as { acquired: boolean }[];
    return rows[0]?.acquired === true;
  }

  private async transactionTimestamp(manager: EntityManager): Promise<Date> {
    const rows = (await manager.query(
      'SELECT transaction_timestamp() AS deleted_at',
    )) as { deleted_at: Date }[];
    const deletedAt = rows[0]?.deleted_at;
    if (!deletedAt) {
      throw new Error('PostgreSQL did not return a transaction timestamp');
    }
    return deletedAt;
  }

  private async softDeleteCandidate(
    manager: EntityManager,
    candidate: RetentionCandidate,
    retentionDays: number,
    deletedAt: Date,
  ): Promise<boolean> {
    const user = await manager
      .getRepository(UserEntity)
      .createQueryBuilder('user')
      .withDeleted()
      .select('user.userId')
      .where('user.user_id = :userId', { userId: candidate.user_id })
      .setLock('pessimistic_write')
      .getOne();
    if (!user) {
      return false;
    }

    const family = await manager
      .getRepository(RefreshTokenFamilyEntity)
      .createQueryBuilder('family')
      .select('family.refreshTokenFamilyId')
      .where('family.refresh_token_family_id = :familyId', {
        familyId: candidate.refresh_token_family_id,
      })
      .andWhere('family.deleted_at IS NULL')
      .andWhere(
        `(family.revoked_at <
            transaction_timestamp() - make_interval(days => CAST(:retentionDays AS integer))
          OR (
            family.revoked_at IS NULL
            AND family.expires_at <
              transaction_timestamp() - make_interval(days => CAST(:retentionDays AS integer))
          ))`,
        { retentionDays },
      )
      .setLock('pessimistic_write')
      .getOne();
    if (!family) {
      return false;
    }

    const sessions = await manager
      .getRepository(LoginSessionEntity)
      .createQueryBuilder('session')
      .select('session.loginSessionId')
      .where('session.refresh_token_family_id = :familyId', {
        familyId: family.refreshTokenFamilyId,
      })
      .andWhere('session.deleted_at IS NULL')
      .orderBy('session.login_session_id', 'ASC')
      .setLock('pessimistic_write')
      .getMany();
    const sessionIds = sessions.map((session) => session.loginSessionId);

    await manager.getRepository(RefreshTokenEntity).update(
      {
        refreshTokenFamilyId: family.refreshTokenFamilyId,
        deletedAt: IsNull(),
      },
      { deletedAt },
    );
    if (sessionIds.length > 0) {
      await manager.getRepository(LoginSessionActivityEntity).update(
        {
          loginSessionId: In(sessionIds),
          deletedAt: IsNull(),
        },
        { deletedAt },
      );
      await manager.getRepository(LoginSessionEntity).update(
        {
          loginSessionId: In(sessionIds),
          deletedAt: IsNull(),
        },
        { deletedAt },
      );
    }
    const result = await manager.getRepository(RefreshTokenFamilyEntity).update(
      {
        refreshTokenFamilyId: family.refreshTokenFamilyId,
        deletedAt: IsNull(),
      },
      { deletedAt },
    );
    return result.affected === 1;
  }
}
