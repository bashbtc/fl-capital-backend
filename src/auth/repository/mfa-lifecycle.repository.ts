import { Injectable } from '@nestjs/common';
import { DataSource, In, IsNull, type EntityManager } from 'typeorm';
import { LoginSessionEntity } from '../../sessions/entity/login-session.entity.js';
import { UserEntity } from '../../users/entity/user.entity.js';
import { MfaAuthenticatorEntity } from '../entity/mfa-authenticator.entity.js';
import { MfaFailureEntity } from '../entity/mfa-failure.entity.js';
import { RefreshTokenFamilyEntity } from '../entity/refresh-token-family.entity.js';

const MFA_FAILURE_LOCK_NAMESPACE = 41_001;

@Injectable()
export class MfaLifecycleRepository {
  constructor(private readonly dataSource: DataSource) {}

  retireAndInvalidateForUser(userId: number): Promise<boolean> {
    return this.dataSource.transaction(async (manager) => {
      const user = await manager.getRepository(UserEntity).findOne({
        where: { userId, deletedAt: IsNull() },
        select: { userId: true },
        lock: { mode: 'pessimistic_write' },
      });
      if (!user) {
        return false;
      }

      await this.retireAndInvalidateLockedUser(manager, userId);
      return true;
    });
  }

  async retireAndInvalidateLockedUser(
    manager: EntityManager,
    userId: number,
  ): Promise<void> {
    const families = await manager
      .getRepository(RefreshTokenFamilyEntity)
      .createQueryBuilder('family')
      .select('family.refreshTokenFamilyId')
      .where('family.user_id = :userId', { userId })
      .andWhere('family.deleted_at IS NULL')
      .orderBy('family.refresh_token_family_id', 'ASC')
      .setLock('pessimistic_write')
      .getMany();
    const familyIds = families.map((family) => family.refreshTokenFamilyId);
    const sessions = await this.lockSessions(manager, familyIds);
    const sessionIds = sessions.map((session) => session.loginSessionId);
    await manager.query('SELECT pg_advisory_xact_lock($1, $2)', [
      MFA_FAILURE_LOCK_NAMESPACE,
      userId,
    ]);
    const changedAt = await this.transactionTimestamp(manager);

    await manager
      .getRepository(UserEntity)
      .createQueryBuilder()
      .update()
      .set({ authVersion: () => 'auth_version + 1' })
      .where('user_id = :userId', { userId })
      .andWhere('deleted_at IS NULL')
      .execute();
    if (familyIds.length > 0) {
      await manager.getRepository(RefreshTokenFamilyEntity).update(
        {
          refreshTokenFamilyId: In(familyIds),
          revokedAt: IsNull(),
          deletedAt: IsNull(),
        },
        { revokedAt: changedAt, revokeReason: 'mfa_change' },
      );
    }
    if (sessionIds.length > 0) {
      await manager.getRepository(LoginSessionEntity).update(
        {
          loginSessionId: In(sessionIds),
          revokedAt: IsNull(),
          deletedAt: IsNull(),
        },
        { revokedAt: changedAt, revokeReason: 'mfa_change' },
      );
    }
    await manager.getRepository(MfaAuthenticatorEntity).update(
      { userId, deletedAt: IsNull() },
      {
        secret: null,
        pendingSecret: null,
        confirmed: false,
        deletedAt: changedAt,
      },
    );
    await manager
      .getRepository(MfaFailureEntity)
      .update({ userId, deletedAt: IsNull() }, { deletedAt: changedAt });
  }

  private lockSessions(
    manager: EntityManager,
    familyIds: number[],
  ): Promise<LoginSessionEntity[]> {
    if (familyIds.length === 0) {
      return Promise.resolve([]);
    }
    return manager
      .getRepository(LoginSessionEntity)
      .createQueryBuilder('session')
      .select('session.loginSessionId')
      .where('session.refresh_token_family_id IN (:...familyIds)', {
        familyIds,
      })
      .andWhere('session.deleted_at IS NULL')
      .orderBy('session.login_session_id', 'ASC')
      .setLock('pessimistic_write')
      .getMany();
  }

  private async transactionTimestamp(manager: EntityManager): Promise<Date> {
    const rows = (await manager.query(
      'SELECT transaction_timestamp() AS changed_at',
    )) as { changed_at: Date }[];
    const changedAt = rows[0]?.changed_at;
    if (!changedAt) {
      throw new Error('PostgreSQL did not return a transaction timestamp');
    }
    return changedAt;
  }
}
