import { Injectable } from '@nestjs/common';
import { DataSource, IsNull, type EntityManager } from 'typeorm';
import type { RoleCode } from '../../authorization/role-code.js';
import { RoleEntity } from '../entity/role.entity.js';
import { UserEntity } from '../entity/user.entity.js';

export interface CreateTemporaryUserInput {
  email: string;
  passwordHash: string;
  role: RoleEntity;
  temporaryPasswordExpiresAt: Date;
}

@Injectable()
export class UserAdministrationRepository {
  constructor(private readonly dataSource: DataSource) {}

  withTransaction<T>(
    operation: (manager: EntityManager) => Promise<T>,
  ): Promise<T> {
    return this.dataSource.transaction(operation);
  }

  lockUsers(
    manager: EntityManager,
    userIds: readonly number[],
  ): Promise<UserEntity[]> {
    const orderedUserIds = [...new Set(userIds)].sort(
      (left, right) => left - right,
    );

    return manager
      .getRepository(UserEntity)
      .createQueryBuilder('user')
      .innerJoinAndSelect('user.role', 'role', 'role.deleted_at IS NULL')
      .where('user.user_id IN (:...userIds)', { userIds: orderedUserIds })
      .andWhere('user.deleted_at IS NULL')
      .orderBy('user.user_id', 'ASC')
      .setLock('pessimistic_write')
      .getMany();
  }

  findAssignableRole(
    manager: EntityManager,
    roleCode: RoleCode,
  ): Promise<RoleEntity | null> {
    return manager.getRepository(RoleEntity).findOne({
      where: { code: roleCode, deletedAt: IsNull() },
    });
  }

  emailIsReserved(manager: EntityManager, email: string): Promise<boolean> {
    return manager
      .getRepository(UserEntity)
      .createQueryBuilder('user')
      .withDeleted()
      .where('user.email = :email', { email })
      .getExists();
  }

  async createTemporaryUser(
    manager: EntityManager,
    input: CreateTemporaryUserInput,
  ): Promise<UserEntity> {
    const userRepository = manager.getRepository(UserEntity);
    const user = await userRepository.save(
      userRepository.create({
        roleId: input.role.roleId,
        email: input.email,
        passwordHash: input.passwordHash,
        mustChangePassword: true,
        temporaryPasswordExpiresAt: input.temporaryPasswordExpiresAt,
        status: 'active',
        authVersion: 1,
        lastSignedInAt: null,
      }),
    );
    user.role = input.role;
    return user;
  }

  async replaceWithTemporaryPassword(
    manager: EntityManager,
    user: UserEntity,
    passwordHash: string,
    temporaryPasswordExpiresAt: Date,
  ): Promise<UserEntity> {
    const result = await manager.getRepository(UserEntity).update(
      { userId: user.userId, deletedAt: IsNull() },
      {
        passwordHash,
        mustChangePassword: true,
        temporaryPasswordExpiresAt,
        authVersion: user.authVersion + 1,
      },
    );
    if (result.affected !== 1) {
      throw new Error('Locked user could not be updated');
    }

    user.passwordHash = passwordHash;
    user.mustChangePassword = true;
    user.temporaryPasswordExpiresAt = temporaryPasswordExpiresAt;
    user.authVersion += 1;
    return user;
  }
}
