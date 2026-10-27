import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { TotpRecord } from '@nestjs/authentication';
import { DataSource, IsNull, Repository } from 'typeorm';
import { UserEntity } from '../../users/entity/user.entity.js';
import { MfaAuthenticatorEntity } from '../entity/mfa-authenticator.entity.js';

@Injectable()
export class MfaAuthenticatorRepository {
  constructor(
    private readonly dataSource: DataSource,
    @InjectRepository(MfaAuthenticatorEntity)
    private readonly authenticatorRepository: Repository<MfaAuthenticatorEntity>,
  ) {}

  findByUserId(userId: number): Promise<MfaAuthenticatorEntity | null> {
    return this.authenticatorRepository.findOneBy({ userId });
  }

  async retireActiveForUser(
    userId: number,
    deletedAt = new Date(),
  ): Promise<boolean> {
    const result = await this.authenticatorRepository
      .createQueryBuilder()
      .update()
      .set({
        secret: null,
        pendingSecret: null,
        confirmed: false,
        deletedAt,
      })
      .where('user_id = :userId', { userId })
      .andWhere('deleted_at IS NULL')
      .execute();
    return result.affected === 1;
  }

  async savePreservingClaimedStep(
    userId: number,
    record: TotpRecord,
  ): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const user = await manager.getRepository(UserEntity).findOne({
        where: { userId, deletedAt: IsNull() },
        select: { userId: true },
        lock: { mode: 'pessimistic_write' },
      });
      if (!user) {
        throw new Error('Active MFA user cannot be found');
      }

      await manager.query(
        `INSERT INTO auth.mfa_authenticator
           (user_id, secret, confirmed, pending_secret, last_used_step, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, now(), now())
         ON CONFLICT (user_id) WHERE deleted_at IS NULL DO UPDATE SET
           secret = EXCLUDED.secret,
           confirmed = EXCLUDED.confirmed,
           pending_secret = EXCLUDED.pending_secret,
           last_used_step = CASE
             WHEN auth.mfa_authenticator.last_used_step IS NULL THEN EXCLUDED.last_used_step
             WHEN EXCLUDED.last_used_step IS NULL THEN auth.mfa_authenticator.last_used_step
             ELSE GREATEST(auth.mfa_authenticator.last_used_step, EXCLUDED.last_used_step)
           END,
           updated_at = now()`,
        [
          userId,
          record.secret,
          record.confirmed,
          record.pendingSecret ?? null,
          record.lastUsedStep ?? null,
        ],
      );
    });
  }

  async claimNewerStep(userId: number, step: number): Promise<boolean> {
    const result = (await this.dataSource.query(
      `UPDATE auth.mfa_authenticator
          SET last_used_step = $2, updated_at = now()
        WHERE user_id = $1
          AND deleted_at IS NULL
          AND EXISTS (
            SELECT 1
              FROM auth."user" AS active_user
             WHERE active_user.user_id = $1
               AND active_user.deleted_at IS NULL
          )
          AND (last_used_step IS NULL OR last_used_step < $2)
      RETURNING mfa_authenticator_id`,
      [userId, step],
    )) as [unknown[], number];
    return result[1] === 1;
  }
}
