import { Injectable } from '@nestjs/common';
import { DataSource, IsNull } from 'typeorm';
import type { RoleCode } from '../../authorization/role-code.js';
import { persistWithConstraints } from '../../database/postgres-error.js';
import { UserEntity } from '../entity/user.entity.js';
import { RoleEntity } from '../entity/role.entity.js';
import {
  USER_EMAIL_CONFLICTS,
  type CreateTemporaryUserInput,
} from './user-administration.repository.js';

@Injectable()
export class UserRepository {
  constructor(private readonly source: DataSource) {}

  findForSignIn(email: string): Promise<UserEntity | null> {
    return this.source
      .getRepository(UserEntity)
      .createQueryBuilder('user')
      .addSelect('user.passwordHash')
      .innerJoinAndSelect('user.role', 'role')
      .where('user.email = :email', { email })
      .getOne();
  }
  findForPasswordChange(userId: number): Promise<UserEntity | null> {
    return this.source
      .getRepository(UserEntity)
      .createQueryBuilder('user')
      .addSelect('user.passwordHash')
      .where('user.user_id = :userId', { userId })
      .getOne();
  }
  findRole(code: RoleCode): Promise<RoleEntity | null> {
    return this.source.getRepository(RoleEntity).findOneBy({ code });
  }
  emailIsReserved(email: string): Promise<boolean> {
    return this.source
      .getRepository(UserEntity)
      .createQueryBuilder('user')
      .withDeleted()
      .where('user.email = :email', { email })
      .getExists();
  }
  createTemporaryUser(input: CreateTemporaryUserInput): Promise<UserEntity> {
    const repository = this.source.getRepository(UserEntity);
    const user = repository.create({
      ...input,
      roleId: input.role.roleId,
      mustChangePassword: true,
      temporaryPasswordExpiresAt: input.temporaryPasswordExpiresAt,
      status: 'active',
      authVersion: 1,
      lastSignedInAt: null,
    });
    return persistWithConstraints(
      () => repository.save(user),
      USER_EMAIL_CONFLICTS,
    );
  }
  async completeTemporaryPassword(
    user: UserEntity,
    passwordHash: string,
  ): Promise<boolean> {
    const result = await this.source
      .getRepository(UserEntity)
      .createQueryBuilder()
      .update()
      .set({
        passwordHash,
        mustChangePassword: false,
        temporaryPasswordExpiresAt: null,
        authVersion: () => 'auth_version + 1',
      })
      .where('user_id = :userId', { userId: user.userId })
      .andWhere('deleted_at IS NULL')
      .andWhere('auth_version = :authVersion', {
        authVersion: user.authVersion,
      })
      .andWhere('must_change_password = true')
      .andWhere('temporary_password_expires_at > now()')
      .execute();
    return result.affected === 1;
  }
  async changePassword(
    user: UserEntity,
    passwordHash: string,
  ): Promise<boolean> {
    const result = await this.source.getRepository(UserEntity).update(
      {
        userId: user.userId,
        authVersion: user.authVersion,
        deletedAt: IsNull(),
      },
      { passwordHash, authVersion: user.authVersion + 1 },
    );
    return result.affected === 1;
  }
  async incrementAuthVersion(userId: number): Promise<number | null> {
    const result = await this.source.query<
      [Array<{ auth_version: number }>, number]
    >(
      'UPDATE auth."user" SET auth_version=auth_version+1, updated_at=now() WHERE user_id=$1 AND deleted_at IS NULL RETURNING auth_version',
      [userId],
    );
    return result[0][0]?.auth_version ?? null;
  }
  async upgradePasswordHash(
    userId: number,
    passwordHash: string,
  ): Promise<void> {
    await this.source
      .getRepository(UserEntity)
      .update({ userId, deletedAt: IsNull() }, { passwordHash });
  }
}
