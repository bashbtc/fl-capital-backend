import { randomBytes } from 'node:crypto';
import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AuthenticationEvents } from '@nestjs/authentication';
import {
  authConfig,
  type RegisteredAuthConfig,
} from '../../auth/auth.config.js';
import { MfaLifecycleRepository } from '../../auth/repository/mfa-lifecycle.repository.js';
import { PasswordHasherService } from '../../auth/service/password-hasher.service.js';
import { Capability } from '../../authorization/capability.js';
import type { RoleCode } from '../../authorization/role-code.js';
import { CapabilityCheckerService } from '../../authorization/service/capability-checker.service.js';
import { SessionRepository } from '../../sessions/repository/session.repository.js';
import type { UserEntity } from '../entity/user.entity.js';
import { UserAdministrationRepository } from '../repository/user-administration.repository.js';
import {
  normalizeEmail,
  type TemporaryPasswordResult,
} from './users.service.js';

@Injectable()
export class UserAdministrationService {
  private readonly temporaryPasswordLifetimeMs: number;

  constructor(
    private readonly administrationRepository: UserAdministrationRepository,
    private readonly passwords: PasswordHasherService,
    private readonly capabilities: CapabilityCheckerService,
    private readonly sessions: SessionRepository,
    private readonly mfaLifecycle: MfaLifecycleRepository,
    private readonly authenticationEvents: AuthenticationEvents,
    @Inject(authConfig.KEY) config: RegisteredAuthConfig,
  ) {
    this.temporaryPasswordLifetimeMs = config.temporaryPasswordSeconds * 1000;
  }

  async provision(
    actorUserId: number,
    email: string,
    roleCode: RoleCode,
  ): Promise<TemporaryPasswordResult> {
    const normalizedEmail = normalizeEmail(email);
    const credential = await this.createTemporaryCredential();

    return this.administrationRepository.withTransaction(async (manager) => {
      const [actor] = await this.administrationRepository.lockUsers(manager, [
        actorUserId,
      ]);
      this.requireCapability(actor, Capability.UserProvision);

      const role = await this.administrationRepository.findAssignableRole(
        manager,
        roleCode,
      );
      if (!role) {
        throw new NotFoundException('Role not found');
      }
      if (
        await this.administrationRepository.emailIsReserved(
          manager,
          normalizedEmail,
        )
      ) {
        throw new ConflictException('A user with this email already exists');
      }

      try {
        const user = await this.administrationRepository.createTemporaryUser(
          manager,
          {
            email: normalizedEmail,
            passwordHash: credential.passwordHash,
            role,
            temporaryPasswordExpiresAt: credential.expiresAt,
          },
        );
        return { user, temporaryPassword: credential.password };
      } catch (error) {
        if (isUniqueViolation(error)) {
          throw new ConflictException('A user with this email already exists');
        }
        throw error;
      }
    });
  }

  async resetPassword(
    actorUserId: number,
    targetUserId: number,
  ): Promise<TemporaryPasswordResult> {
    const credential = await this.createTemporaryCredential();

    return this.administrationRepository.withTransaction(async (manager) => {
      const users = await this.administrationRepository.lockUsers(manager, [
        actorUserId,
        targetUserId,
      ]);
      const actor = users.find((user) => user.userId === actorUserId);
      const target = users.find((user) => user.userId === targetUserId);
      this.requireCapability(actor, Capability.UserResetPassword);
      if (!target) {
        throw new NotFoundException('User not found');
      }

      const user =
        await this.administrationRepository.replaceWithTemporaryPassword(
          manager,
          target,
          credential.passwordHash,
          credential.expiresAt,
        );
      await this.sessions.revokeAllForLockedUser(
        manager,
        targetUserId,
        new Date(),
        'password_reset',
      );
      return { user, temporaryPassword: credential.password };
    });
  }

  async resetMfa(actorUserId: number, targetUserId: number): Promise<void> {
    await this.administrationRepository.withTransaction(async (manager) => {
      const users = await this.administrationRepository.lockUsers(manager, [
        actorUserId,
        targetUserId,
      ]);
      const actor = users.find((user) => user.userId === actorUserId);
      const target = users.find((user) => user.userId === targetUserId);
      this.requireCapability(actor, Capability.UserResetMfa);
      if (!target) {
        throw new NotFoundException('User not found');
      }

      await this.mfaLifecycle.retireAndInvalidateLockedUser(
        manager,
        targetUserId,
      );
    });
    this.authenticationEvents.emit({
      type: 'mfa-disabled',
      userId: String(targetUserId),
    });
  }

  private requireCapability(
    actor: UserEntity | undefined,
    capability: Capability,
  ): void {
    if (
      !actor ||
      actor.status !== 'active' ||
      !this.capabilities.roleAllows(actor.role.code, capability)
    ) {
      throw new ForbiddenException('Insufficient permission');
    }
  }

  private async createTemporaryCredential(): Promise<{
    password: string;
    passwordHash: string;
    expiresAt: Date;
  }> {
    const password = randomBytes(18).toString('base64url');
    return {
      password,
      passwordHash: await this.passwords.hash(password),
      expiresAt: new Date(Date.now() + this.temporaryPasswordLifetimeMs),
    };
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
