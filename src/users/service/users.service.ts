import { UserRepository } from '../repository/user.repository.js';
import { UserError } from '../users.errors.js';
import { randomBytes } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { PasswordHasherService } from '../../auth/service/password-hasher.service.js';
import {
  authConfig,
  type RegisteredAuthConfig,
} from '../../auth/auth.config.js';
import { UserEntity } from '../entity/user.entity.js';
import type { RoleCode } from '../../authorization/role-code.js';
import { normalizeUserProfile, type UserProfile } from '../user-profile.js';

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
    private readonly repository: UserRepository,
    private readonly passwords: PasswordHasherService,
    @Inject(authConfig.KEY) config: RegisteredAuthConfig,
  ) {
    this.temporaryPasswordLifetimeMs = config.temporaryPasswordSeconds * 1000;
  }

  async findForSignIn(email: string): Promise<UserEntity | null> {
    return this.repository.findForSignIn(normalizeEmail(email));
  }

  async provision(
    email: string,
    roleCode: RoleCode,
    profile: UserProfile,
  ): Promise<TemporaryPasswordResult> {
    const normalizedEmail = normalizeEmail(email);
    const normalizedProfile = normalizeUserProfile(profile);
    const role = await this.repository.findRole(roleCode);

    if (!role) {
      throw new UserError('user_role_not_found');
    }

    if (await this.repository.emailIsReserved(normalizedEmail)) {
      throw new UserError('user_email_reserved');
    }

    const temporaryPassword = this.generateTemporaryPassword();
    const passwordHash = await this.passwords.hash(temporaryPassword);
    const expiresAt = new Date(Date.now() + this.temporaryPasswordLifetimeMs);

    const user = await this.repository.createTemporaryUser({
      ...normalizedProfile,
      email: normalizedEmail,
      passwordHash,
      role,
      temporaryPasswordExpiresAt: expiresAt,
    });
    user.role = role;
    return { user, temporaryPassword };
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
      throw new UserError('temporary_password_invalid');
    }

    if (await this.passwords.verify(user.passwordHash, newPassword)) {
      throw new UserError('password_unchanged');
    }

    const passwordHash = await this.passwords.hash(newPassword);
    if (
      !(await this.repository.completeTemporaryPassword(user, passwordHash))
    ) {
      throw new UserError('temporary_password_invalid');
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
    const user = await this.repository.findForPasswordChange(userId);
    const valid = await this.passwords.verify(
      user?.passwordHash,
      currentPassword,
    );

    if (!user || !valid || user.status !== 'active') {
      throw new UserError('current_password_invalid');
    }

    if (await this.passwords.verify(user.passwordHash, newPassword)) {
      throw new UserError('password_unchanged');
    }

    const passwordHash = await this.passwords.hash(newPassword);
    if (!(await this.repository.changePassword(user, passwordHash))) {
      throw new UserError('current_password_invalid');
    }
    user.passwordHash = passwordHash;
    user.authVersion += 1;
    return user;
  }

  async incrementAuthVersion(userId: number): Promise<number> {
    const version = await this.repository.incrementAuthVersion(userId);
    if (version === null) throw new UserError('user_not_found');
    return version;
  }

  async updateHashWithoutInvalidating(
    userId: number,
    passwordHash: string,
  ): Promise<void> {
    await this.repository.upgradePasswordHash(userId, passwordHash);
  }

  private generateTemporaryPassword(): string {
    return randomBytes(18).toString('base64url');
  }
}
