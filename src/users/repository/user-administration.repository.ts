import { persistWithConstraints } from '../../database/postgres-error.js';
import { UserError } from '../users.errors.js';
import { Injectable } from '@nestjs/common';
import { DataSource, IsNull, type EntityManager } from 'typeorm';
import type { RoleCode } from '../../authorization/role-code.js';
import { MfaAuthenticatorEntity } from '../../auth/entity/mfa-authenticator.entity.js';
import { LoginSessionEntity } from '../../sessions/entity/login-session.entity.js';
import type {
  ListUsersQueryDto,
  UserMfaState,
  UserPublicStatus,
} from '../dto/list-users-query.dto.js';
import { RoleEntity } from '../entity/role.entity.js';
import { UserEntity } from '../entity/user.entity.js';

export const USER_EMAIL_CONFLICTS = {
  UQ_e12875dfb3b1d92d7d7c5377e22: () => new UserError('user_email_reserved'),
};

export interface CreateTemporaryUserInput {
  firstName: string;
  middleName: string;
  lastName: string;
  email: string;
  passwordHash: string;
  role: RoleEntity;
  temporaryPasswordExpiresAt: Date;
}

export interface ManagedUserRecord {
  userId: number;
  firstName: string;
  middleName: string;
  lastName: string;
  email: string;
  role: RoleCode;
  status: UserPublicStatus;
  mfaState: UserMfaState;
  mustChangePassword: boolean;
  lastSignedInAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface ManagedUserPage {
  items: ManagedUserRecord[];
  total: number;
}

interface ManagedUserRow {
  user_id: number;
  first_name: string;
  middle_name: string;
  last_name: string;
  email: string;
  role: RoleCode;
  status: 'active' | 'disabled' | 'locked';
  mfa_enrolled: boolean;
  must_change_password: boolean;
  last_signed_in_at: Date | null;
  created_at: Date;
  updated_at: Date;
  total_count?: string;
}

@Injectable()
export class UserAdministrationRepository {
  constructor(private readonly dataSource: DataSource) {}

  withTransaction<T>(
    operation: (manager: EntityManager) => Promise<T>,
  ): Promise<T> {
    return this.dataSource.transaction(operation);
  }

  async findPage(query: ListUsersQueryDto): Promise<ManagedUserPage> {
    const parameters: unknown[] = [];
    const conditions = ['user_row.deleted_at IS NULL'];
    const addParameter = (value: unknown): string => {
      parameters.push(value);
      return `$${parameters.length}`;
    };
    const search = query.q.trim();
    if (search) {
      const searchValue = addParameter(`%${escapeLike(search)}%`);
      const numericId = /^\d+$/u.test(search) ? Number(search) : NaN;
      const id =
        Number.isSafeInteger(numericId) && numericId <= 2_147_483_647
          ? numericId
          : null;
      const idCondition =
        id === null
          ? ''
          : ` OR user_row.user_id = ${addParameter(id)}::integer`;
      conditions.push(`(
        user_row.first_name ILIKE ${searchValue} ESCAPE '\\'
        OR user_row.middle_name ILIKE ${searchValue} ESCAPE '\\'
        OR user_row.last_name ILIKE ${searchValue} ESCAPE '\\'
        OR user_row.email ILIKE ${searchValue} ESCAPE '\\'
        ${idCondition}
      )`);
    }
    if (query.role) {
      conditions.push(`role.code = ${addParameter(query.role)}`);
    }
    if (query.status) {
      conditions.push(
        query.status === 'blocked'
          ? `user_row.status IN ('disabled', 'locked')`
          : `user_row.status = ${addParameter('active')}`,
      );
    }
    const mfaExists = `EXISTS (
      SELECT 1
        FROM auth.mfa_authenticator authenticator
       WHERE authenticator.user_id = user_row.user_id
         AND authenticator.confirmed = true
         AND authenticator.deleted_at IS NULL
    )`;
    if (query.mfaState) {
      conditions.push(
        `${query.mfaState === 'enrolled' ? '' : 'NOT '}${mfaExists}`,
      );
    }

    const direction = query.direction === 'desc' ? 'DESC' : 'ASC';
    const orderExpression = {
      name: [
        `user_row.last_name ${direction}`,
        `user_row.first_name ${direction}`,
        `user_row.middle_name ${direction}`,
      ].join(', '),
      role: 'role.code',
      status: 'user_row.status',
      mfa: mfaExists,
      lastSignIn: 'user_row.last_signed_in_at',
      userId: 'user_row.user_id',
    }[query.sort];
    const countParameters = [...parameters];
    const countRows = (await this.dataSource.query(
      `SELECT count(*)::integer AS total_count
         FROM auth."user" user_row
         JOIN auth.role role
           ON role.role_id = user_row.role_id
          AND role.deleted_at IS NULL
        WHERE ${conditions.join(' AND ')}`,
      countParameters,
    )) as Array<{ total_count: number }>;
    const limit = addParameter(query.pageSize);
    const offset = addParameter((query.page - 1) * query.pageSize);
    const rows = (await this.dataSource.query(
      `SELECT user_row.user_id,
              user_row.first_name,
              user_row.middle_name,
              user_row.last_name,
              user_row.email,
              role.code AS role,
              user_row.status,
              ${mfaExists} AS mfa_enrolled,
              user_row.must_change_password,
              user_row.last_signed_in_at,
              user_row.created_at,
              user_row.updated_at
         FROM auth."user" user_row
         JOIN auth.role role
           ON role.role_id = user_row.role_id
          AND role.deleted_at IS NULL
        WHERE ${conditions.join(' AND ')}
        ORDER BY ${orderExpression}${query.sort === 'name' ? '' : ` ${direction}`} NULLS LAST,
                 user_row.user_id ${direction}
        LIMIT ${limit} OFFSET ${offset}`,
      parameters,
    )) as ManagedUserRow[];
    return {
      items: rows.map(toManagedUser),
      total: Number(countRows[0]?.total_count ?? 0),
    };
  }

  async findManagedUser(userId: number): Promise<ManagedUserRecord | null> {
    const rows = (await this.dataSource.query(
      `SELECT user_row.user_id,
              user_row.first_name,
              user_row.middle_name,
              user_row.last_name,
              user_row.email,
              role.code AS role,
              user_row.status,
              EXISTS (
                SELECT 1
                  FROM auth.mfa_authenticator authenticator
                 WHERE authenticator.user_id = user_row.user_id
                   AND authenticator.confirmed = true
                   AND authenticator.deleted_at IS NULL
              ) AS mfa_enrolled,
              user_row.must_change_password,
              user_row.last_signed_in_at,
              user_row.created_at,
              user_row.updated_at
         FROM auth."user" user_row
         JOIN auth.role role
           ON role.role_id = user_row.role_id
          AND role.deleted_at IS NULL
        WHERE user_row.user_id = $1
          AND user_row.deleted_at IS NULL`,
      [userId],
    )) as ManagedUserRow[];
    return rows[0] ? toManagedUser(rows[0]) : null;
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

  lockBootstrapUser(
    manager: EntityManager,
    email: string,
  ): Promise<UserEntity | null> {
    return manager
      .getRepository(UserEntity)
      .createQueryBuilder('bootstrap_user')
      .innerJoinAndSelect(
        'bootstrap_user.role',
        'role',
        'role.deleted_at IS NULL',
      )
      .where('bootstrap_user.email = :email', { email })
      .setLock('pessimistic_write', undefined, ['bootstrap_user'])
      .getOne();
  }

  async hasBootstrapAuthenticationHistory(
    manager: EntityManager,
    userId: number,
  ): Promise<boolean> {
    const hasSession = await manager
      .getRepository(LoginSessionEntity)
      .createQueryBuilder('session')
      .withDeleted()
      .where('session.user_id = :userId', { userId })
      .getExists();
    if (hasSession) return true;
    return manager
      .getRepository(MfaAuthenticatorEntity)
      .createQueryBuilder('authenticator')
      .withDeleted()
      .where('authenticator.user_id = :userId', { userId })
      .getExists();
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
    const user = await persistWithConstraints(
      () =>
        userRepository.save(
          userRepository.create({
            roleId: input.role.roleId,
            firstName: input.firstName,
            middleName: input.middleName,
            lastName: input.lastName,
            email: input.email,
            passwordHash: input.passwordHash,
            mustChangePassword: true,
            temporaryPasswordExpiresAt: input.temporaryPasswordExpiresAt,
            status: 'active',
            authVersion: 1,
            lastSignedInAt: null,
          }),
        ),
      USER_EMAIL_CONFLICTS,
    );
    user.role = input.role;
    return user;
  }

  async updateLockedProfile(
    manager: EntityManager,
    user: UserEntity,
    input: {
      firstName: string;
      middleName: string;
      lastName: string;
      email: string;
      role: RoleEntity;
      updatedAt: Date;
      authVersion: number;
    },
  ): Promise<UserEntity> {
    const result = await persistWithConstraints(
      () =>
        manager.getRepository(UserEntity).update(
          { userId: user.userId, deletedAt: IsNull() },
          {
            firstName: input.firstName,
            middleName: input.middleName,
            lastName: input.lastName,
            email: input.email,
            roleId: input.role.roleId,
            updatedAt: input.updatedAt,
            authVersion: input.authVersion,
          },
        ),
      USER_EMAIL_CONFLICTS,
    );
    if (result.affected !== 1) {
      throw new Error('Locked user could not be updated');
    }
    user.firstName = input.firstName;
    user.middleName = input.middleName;
    user.lastName = input.lastName;
    user.email = input.email;
    user.role = input.role;
    user.roleId = input.role.roleId;
    user.updatedAt = input.updatedAt;
    user.authVersion = input.authVersion;
    return user;
  }

  async setLockedStatus(
    manager: EntityManager,
    user: UserEntity,
    status: 'active' | 'disabled',
    changedAt: Date,
  ): Promise<UserEntity> {
    const authVersion =
      status === 'disabled' ? user.authVersion + 1 : user.authVersion;
    const result = await manager
      .getRepository(UserEntity)
      .update(
        { userId: user.userId, deletedAt: IsNull() },
        { status, authVersion, updatedAt: changedAt },
      );
    if (result.affected !== 1) {
      throw new Error('Locked user status could not be updated');
    }
    user.status = status;
    user.authVersion = authVersion;
    user.updatedAt = changedAt;
    return user;
  }

  async lockAdministratorRoster(manager: EntityManager): Promise<void> {
    await manager.query('SELECT pg_advisory_xact_lock($1, $2)', [41_002, 1]);
  }

  countOtherActiveAdministrators(
    manager: EntityManager,
    excludedUserId: number,
  ): Promise<number> {
    return manager
      .getRepository(UserEntity)
      .createQueryBuilder('user')
      .innerJoin('user.role', 'role', 'role.deleted_at IS NULL')
      .where('user.user_id <> :excludedUserId', { excludedUserId })
      .andWhere('user.status = :status', { status: 'active' })
      .andWhere('user.deleted_at IS NULL')
      .andWhere('role.code = :roleCode', { roleCode: 'administrator' })
      .getCount();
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

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/gu, (character) => `\\${character}`);
}

function toManagedUser(row: ManagedUserRow): ManagedUserRecord {
  return {
    userId: row.user_id,
    firstName: row.first_name,
    middleName: row.middle_name,
    lastName: row.last_name,
    email: row.email,
    role: row.role,
    status: row.status === 'active' ? 'active' : 'blocked',
    mfaState: row.mfa_enrolled ? 'enrolled' : 'enrollment_required',
    mustChangePassword: row.must_change_password,
    lastSignedInAt: row.last_signed_in_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}
