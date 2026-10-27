import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, IsNull, MoreThan, Repository } from 'typeorm';
import { UserEntity } from '../../users/entity/user.entity.js';
import { MfaAuthenticatorEntity } from '../entity/mfa-authenticator.entity.js';
import { MfaFailureEntity } from '../entity/mfa-failure.entity.js';

const MFA_FAILURE_CLEANUP_LOCK_NAMESPACE = 41_002;
const MFA_FAILURE_CLEANUP_LOCK_KEY = 2;

@Injectable()
export class MfaFailureRepository {
  constructor(
    private readonly dataSource: DataSource,
    @InjectRepository(MfaFailureEntity)
    private readonly failureRepository: Repository<MfaFailureEntity>,
  ) {}

  recordAndCountWithinWindow(
    userId: number,
    windowMs: number,
    now: number,
  ): Promise<number> {
    return this.dataSource.transaction(async (manager) => {
      const user = await manager.getRepository(UserEntity).findOne({
        where: { userId, deletedAt: IsNull() },
        select: { userId: true },
        lock: { mode: 'pessimistic_write' },
      });
      if (!user) {
        return 0;
      }
      await manager.query('SELECT pg_advisory_xact_lock(41001, $1)', [userId]);
      const authenticator = await manager
        .getRepository(MfaAuthenticatorEntity)
        .findOne({
          where: { userId },
          select: { mfaAuthenticatorId: true },
        });
      if (!authenticator) {
        return 0;
      }
      await manager.getRepository(MfaFailureEntity).insert({
        userId,
        failedAt: new Date(now),
      });
      return manager.getRepository(MfaFailureEntity).count({
        where: {
          userId,
          failedAt: MoreThan(new Date(now - windowMs)),
        },
      });
    });
  }

  countWithinWindow(
    userId: number,
    windowMs: number,
    now: number,
  ): Promise<number> {
    return this.failureRepository.count({
      where: {
        userId,
        failedAt: MoreThan(new Date(now - windowMs)),
      },
    });
  }

  async clearActiveForUser(
    userId: number,
    deletedAt = new Date(),
  ): Promise<number> {
    const result = await this.failureRepository.update(
      { userId, deletedAt: IsNull() },
      { deletedAt },
    );
    return result.affected ?? 0;
  }

  softDeleteExpiredBatch(
    maximumAgeMs: number,
    batchSize: number,
  ): Promise<number> {
    return this.dataSource.transaction(async (manager) => {
      const locks = (await manager.query(
        'SELECT pg_try_advisory_xact_lock($1, $2) AS acquired',
        [MFA_FAILURE_CLEANUP_LOCK_NAMESPACE, MFA_FAILURE_CLEANUP_LOCK_KEY],
      )) as { acquired: boolean }[];
      if (!locks[0]?.acquired) {
        return 0;
      }

      const result = (await manager.query(
        `WITH candidates AS (
           SELECT mfa_failure_id
             FROM auth.mfa_failure
            WHERE deleted_at IS NULL
              AND failed_at < transaction_timestamp() - ($1 * interval '1 millisecond')
            ORDER BY mfa_failure_id
            LIMIT $2
            FOR UPDATE SKIP LOCKED
         )
         UPDATE auth.mfa_failure AS failure
            SET deleted_at = transaction_timestamp()
           FROM candidates
          WHERE failure.mfa_failure_id = candidates.mfa_failure_id
            AND failure.deleted_at IS NULL
        RETURNING failure.mfa_failure_id`,
        [maximumAgeMs, batchSize],
      )) as [unknown[], number];
      return result[1];
    });
  }
}
