import { randomBytes } from 'node:crypto';
import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, IsNull, Repository } from 'typeorm';
import { PasswordHasherService } from '../../auth/service/password-hasher.service.js';
import {
  authConfig,
  type RegisteredAuthConfig,
} from '../../auth/auth.config.js';
import { RoleEntity } from '../entity/role.entity.js';
import { UserEntity } from '../entity/user.entity.js';
import type { RoleCode } from '../../authorization/role-code.js';

export interface TemporaryPasswordResult {
  user: UserEntity;
  temporaryPassword: string;
}

export function normalizeEmail(email: string): string {
  return email.trim().normalize('NFKC').toLowerCase();
}

@Injectable()
export class UsersService {
  private readonly temporaryPasswordLifetimeMs: number;

  constructor(
    @InjectRepository(UserEntity)
    private readonly userRepository: Repository<UserEntity>,
    @InjectRepository(RoleEntity)
    private readonly roleRepository: Repository<RoleEntity>,
    private readonly dataSource: DataSource,
    private readonly passwords: PasswordHasherService,
    @Inject(authConfig.KEY) config: RegisteredAuthConfig,
  ) {
    this.temporaryPasswordLifetimeMs = config.temporaryPasswordSeconds * 1000;
  }

  async findForSignIn(email: string): Promise<UserEntity | null> {
    return this.userRepository
      .createQueryBuilder('user')
      .addSelect('user.passwordHash')
      .innerJoinAndSelect('user.role', 'role')
      .where('user.email = :email', { email: normalizeEmail(email) })
      .getOne();
  }

  async provision(
    email: string,
    roleCode: RoleCode,
  ): Promise<TemporaryPasswordResult> {
    const normalizedEmail = normalizeEmail(email);
    const role = await this.roleRepository.findOneBy({ code: roleCode });

    if (!role) {
      throw new NotFoundException('Role not found');
    }

    if (await this.userRepository.existsBy({ email: normalizedEmail })) {
      throw new ConflictException('A user with this email already exists');
    }

    const temporaryPassword = this.generateTemporaryPassword();
    const passwordHash = await this.passwords.hash(temporaryPassword);
    const expiresAt = new Date(Date.now() + this.temporaryPasswordLifetimeMs);

    try {
      const user = await this.userRepository.save(
        this.userRepository.create({
          roleId: role.roleId,
          email: normalizedEmail,
          passwordHash,
          mustChangePassword: true,
          temporaryPasswordExpiresAt: expiresAt,
          status: 'active',
          authVersion: 1,
          lastSignedInAt: null,
        }),
      );
      user.role = role;
      return { user, temporaryPassword };
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictException('A user with this email already exists');
      }
      throw error;
    }
  }

  async completeTemporaryPassword(
    email: string,
    temporaryPassword: string,
    newPassword: string,
  ): Promise<UserEntity> {
    const user = await this.findForSignIn(email);
    const valid = await this.passwords.verify(
      user?.passwordHash,
      temporaryPassword,
    );

    if (
      !user ||
      !valid ||
      !user.mustChangePassword ||
      !user.temporaryPasswordExpiresAt ||
      user.temporaryPasswordExpiresAt.getTime() <= Date.now() ||
      user.status !== 'active'
    ) {
      throw new UnauthorizedException(
        'Temporary password is invalid or expired',
      );
    }

    if (await this.passwords.verify(user.passwordHash, newPassword)) {
      throw new ConflictException('New password must be different');
    }

    const passwordHash = await this.passwords.hash(newPassword);
    const result = await this.userRepository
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

    if (result.affected !== 1) {
      throw new UnauthorizedException(
        'Temporary password is invalid or expired',
      );
    }

    user.authVersion += 1;
    user.mustChangePassword = false;
    user.temporaryPasswordExpiresAt = null;
    return user;
  }

  async changePassword(
    userId: number,
    currentPassword: string,
    newPassword: string,
  ): Promise<UserEntity> {
    const user = await this.userRepository
      .createQueryBuilder('user')
      .addSelect('user.passwordHash')
      .where('user.user_id = :userId', { userId })
      .getOne();
    const valid = await this.passwords.verify(
      user?.passwordHash,
      currentPassword,
    );

    if (!user || !valid || user.status !== 'active') {
      throw new UnauthorizedException('Current password is invalid');
    }

    if (await this.passwords.verify(user.passwordHash, newPassword)) {
      throw new ConflictException('New password must be different');
    }

    const passwordHash = await this.passwords.hash(newPassword);
    const result = await this.userRepository.update(
      {
        userId,
        authVersion: user.authVersion,
        deletedAt: IsNull(),
      },
      { passwordHash, authVersion: user.authVersion + 1 },
    );
    if (result.affected !== 1) {
      throw new UnauthorizedException('Current password is invalid');
    }
    user.passwordHash = passwordHash;
    user.authVersion += 1;
    return user;
  }

  async incrementAuthVersion(userId: number): Promise<number> {
    const result = (await this.dataSource.query(
      `UPDATE auth."user"
          SET auth_version = auth_version + 1, updated_at = now()
        WHERE user_id = $1
          AND deleted_at IS NULL
      RETURNING auth_version`,
      [userId],
    )) as [{ auth_version: number }[], number];
    const rows = result[0];

    if (!rows[0]) {
      throw new NotFoundException('User not found');
    }

    return rows[0].auth_version;
  }

  async updateHashWithoutInvalidating(
    userId: number,
    passwordHash: string,
  ): Promise<void> {
    await this.userRepository.update(
      { userId, deletedAt: IsNull() },
      { passwordHash },
    );
  }

  private generateTemporaryPassword(): string {
    return randomBytes(18).toString('base64url');
  }
}

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === '23505'
  );
}
