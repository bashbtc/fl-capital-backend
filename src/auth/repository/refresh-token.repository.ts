import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { RefreshTokenRecord } from '@nestjs/authentication';
import { DataSource, IsNull, Repository } from 'typeorm';
import { RefreshTokenEntity } from '../entity/refresh-token.entity.js';
import { RefreshTokenFamilyEntity } from '../entity/refresh-token-family.entity.js';
import { UserEntity } from '../../users/entity/user.entity.js';
import type { AuthenticationMethod } from '../authentication-method.js';

export interface RefreshTokenContext {
  sessionUuid: string;
  familyExpiresAt: Date;
  claims: Record<string, unknown> | null;
}

export interface RefreshSessionContext extends RefreshTokenContext {
  userId: number;
  authenticationMethods: AuthenticationMethod[];
  claims: Record<string, unknown> | null;
}

@Injectable()
export class RefreshTokenRepository {
  constructor(
    private readonly dataSource: DataSource,
    @InjectRepository(RefreshTokenEntity)
    private readonly refreshTokenRepository: Repository<RefreshTokenEntity>,
    @InjectRepository(RefreshTokenFamilyEntity)
    private readonly refreshTokenFamilyRepository: Repository<RefreshTokenFamilyEntity>,
  ) {}

  findByHash(tokenHash: string): Promise<RefreshTokenEntity | null> {
    return this.refreshTokenRepository
      .createQueryBuilder('token')
      .innerJoinAndSelect('token.family', 'family', 'family.deleted_at IS NULL')
      .innerJoin('family.user', 'user', 'user.deleted_at IS NULL')
      .where('token.token_hash = :tokenHash', { tokenHash })
      .andWhere('token.deleted_at IS NULL')
      .getOne();
  }

  async findContextByHash(
    tokenHash: string,
  ): Promise<RefreshTokenContext | null> {
    const token = await this.findByHash(tokenHash);

    return token
      ? {
          sessionUuid: token.family.sessionUuid,
          familyExpiresAt: token.family.expiresAt,
          claims: token.family.claims,
        }
      : null;
  }

  async findSessionContextByHash(
    tokenHash: string,
  ): Promise<RefreshSessionContext | null> {
    const token = await this.refreshTokenRepository
      .createQueryBuilder('token')
      .innerJoinAndSelect('token.family', 'family', 'family.deleted_at IS NULL')
      .innerJoinAndSelect(
        'family.loginSession',
        'session',
        'session.deleted_at IS NULL',
      )
      .innerJoin('family.user', 'user', 'user.deleted_at IS NULL')
      .where('token.token_hash = :tokenHash', { tokenHash })
      .andWhere('token.deleted_at IS NULL')
      .getOne();

    if (!token?.family.loginSession) {
      return null;
    }

    return {
      sessionUuid: token.family.sessionUuid,
      familyExpiresAt: token.family.expiresAt,
      userId: token.family.userId,
      authenticationMethods: token.family.loginSession.authenticationMethods,
      claims: token.family.claims,
    };
  }

  async saveIssuedToken(
    record: RefreshTokenRecord,
    userId: number,
    sessionUuid: string,
  ): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const user = await manager.getRepository(UserEntity).findOne({
        where: { userId, deletedAt: IsNull() },
        select: { userId: true },
        lock: { mode: 'pessimistic_write' },
      });
      if (!user) {
        throw new Error('Active refresh-token user cannot be found');
      }

      const familyRepository = manager.getRepository(RefreshTokenFamilyEntity);
      let family = await familyRepository.findOne({
        where: { familyKey: record.familyId, deletedAt: IsNull() },
        lock: { mode: 'pessimistic_write' },
      });

      if (!family) {
        family = await familyRepository.save(
          familyRepository.create({
            familyKey: record.familyId,
            userId,
            sessionUuid,
            expiresAt: record.familyExpiresAt,
            revokedAt: null,
            revokeReason: null,
            claims: record.claims ?? null,
          }),
        );
      } else if (
        family.userId !== userId ||
        family.sessionUuid !== sessionUuid ||
        family.expiresAt.getTime() !== record.familyExpiresAt.getTime()
      ) {
        throw new Error('Refresh-token family invariants do not match');
      }

      await manager.getRepository(RefreshTokenEntity).insert({
        tokenHash: record.id,
        refreshTokenFamilyId: family.refreshTokenFamilyId,
        createdAt: record.createdAt,
        expiresAt: record.expiresAt,
        usedAt: record.usedAt ?? null,
      });
    });
  }

  async consumeIfUnused(tokenHash: string, usedAt: Date): Promise<boolean> {
    const result = await this.refreshTokenRepository.update(
      { tokenHash, usedAt: IsNull(), deletedAt: IsNull() },
      { usedAt },
    );
    return result.affected === 1;
  }

  async familyIsUnavailable(familyKey: string, now: Date): Promise<boolean> {
    const family = await this.refreshTokenFamilyRepository
      .createQueryBuilder('family')
      .innerJoinAndSelect(
        'family.loginSession',
        'session',
        'session.deleted_at IS NULL',
      )
      .innerJoinAndSelect('family.user', 'user', 'user.deleted_at IS NULL')
      .where('family.family_key = :familyKey', { familyKey })
      .andWhere('family.deleted_at IS NULL')
      .getOne();

    return (
      !family ||
      family.revokedAt !== null ||
      family.expiresAt <= now ||
      !family.loginSession ||
      family.loginSession.revokedAt !== null ||
      family.loginSession.expiresAt <= now ||
      family.user.status !== 'active' ||
      family.user.mustChangePassword ||
      family.user.authVersion !== family.loginSession.authVersion
    );
  }
}
