import { SessionError } from '../../sessions/sessions.errors.js';
import { UserError } from '../users.errors.js';
import { AuditWriter } from '../../audit/service/audit-writer.service.js';
import type { UserAuditContext } from '../../audit/audit.types.js';
import { UserActivityRepository } from '../repository/user-activity.repository.js';
import {
  encodeActivityCursor,
  decodeActivityCursor,
} from '../user-activity.js';
import type { UserChangedField } from '../audit/user-audit.definitions.js';
import { randomBytes } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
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
import type { CreateUserDto } from '../dto/create-user.dto.js';
import type { ListUsersQueryDto } from '../dto/list-users-query.dto.js';
import type { UpdateUserDto } from '../dto/update-user.dto.js';
import type { UserEntity } from '../entity/user.entity.js';
import {
  UserAdministrationRepository,
  type ManagedUserPage,
  type ManagedUserRecord,
} from '../repository/user-administration.repository.js';
import { normalizeUserProfile } from '../user-profile.js';
import { normalizeEmail } from './users.service.js';

export type AdministrationActor = UserAuditContext;

export interface ProvisionedManagedUser {
  user: ManagedUserRecord;
  temporaryPassword: string;
  temporaryPasswordExpiresAt: Date;
}

export interface ResetManagedPasswordResult {
  userId: number;
  temporaryPassword: string;
  temporaryPasswordExpiresAt: Date;
}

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
    private readonly audit: AuditWriter,
    private readonly activityRepository: UserActivityRepository,
  ) {
    this.temporaryPasswordLifetimeMs = config.temporaryPasswordSeconds * 1000;
  }

  async list(query: ListUsersQueryDto): Promise<
    ManagedUserPage & {
      page: number;
      pageSize: number;
      pages: number;
    }
  > {
    const result = await this.administrationRepository.findPage(query);
    return {
      ...result,
      page: query.page,
      pageSize: query.pageSize,
      pages: Math.max(1, Math.ceil(result.total / query.pageSize)),
    };
  }

  async get(userId: number): Promise<ManagedUserRecord> {
    return this.findManagedUserOrThrow(userId);
  }

  async activity(
    userId: number,
    cursorValue: string | undefined,
    limit: number,
  ) {
    await this.findManagedUserOrThrow(userId);
    const cursor = cursorValue ? decodeActivityCursor(cursorValue) : null;
    const rows = await this.activityRepository.findActivity(
      userId,
      cursor,
      limit + 1,
    );
    const hasMore = rows.length > limit;
    const page = hasMore ? rows.slice(0, limit) : rows;
    const last = page.at(-1);
    return {
      items: page.map(({ cursor: _cursor, ...item }) => item),
      nextCursor: hasMore && last ? encodeActivityCursor(last.cursor) : null,
    };
  }

  async provision(
    actor: AdministrationActor,
    input: CreateUserDto,
  ): Promise<ProvisionedManagedUser> {
    const profile = normalizeUserProfile(input);
    const normalizedEmail = normalizeEmail(input.email);
    const credential = await this.createTemporaryCredential();

    const userId = await this.administrationRepository.withTransaction(
      async (manager) => {
        const [freshActor] = await this.administrationRepository.lockUsers(
          manager,
          [actor.userId],
        );
        this.requireCapability(freshActor, Capability.UserProvision);

        const role = await this.administrationRepository.findAssignableRole(
          manager,
          input.roleCode,
        );
        if (!role) {
          throw new UserError('user_role_not_found');
        }
        if (role.code === 'administrator') {
          this.requireCapability(
            freshActor,
            Capability.UserAssignAdministrator,
          );
        }
        if (
          await this.administrationRepository.emailIsReserved(
            manager,
            normalizedEmail,
          )
        ) {
          throw new UserError('user_email_reserved');
        }

        const user = await this.administrationRepository.createTemporaryUser(
          manager,
          {
            ...profile,
            email: normalizedEmail,
            passwordHash: credential.passwordHash,
            role,
            temporaryPasswordExpiresAt: credential.expiresAt,
          },
        );
        await this.audit.append(
          {
            action: 'user.created',
            payloadVersion: 1,
            resourceId: String(user.userId),
            details: { role: role.code },
          },
          actor,
          manager,
        );
        return user.userId;
      },
    );

    return {
      user: await this.findManagedUserOrThrow(userId),
      temporaryPassword: credential.password,
      temporaryPasswordExpiresAt: credential.expiresAt,
    };
  }

  async update(
    actor: AdministrationActor,
    targetUserId: number,
    input: UpdateUserDto,
  ): Promise<ManagedUserRecord> {
    const profile = normalizeUserProfile(input);
    const email = normalizeEmail(input.email);

    await this.administrationRepository.withTransaction(async (manager) => {
      await this.administrationRepository.lockAdministratorRoster(manager);
      const users = await this.administrationRepository.lockUsers(manager, [
        actor.userId,
        targetUserId,
      ]);
      const freshActor = users.find((user) => user.userId === actor.userId);
      const target = users.find((user) => user.userId === targetUserId);
      this.requireCapability(freshActor, Capability.UserUpdate);
      if (!target) {
        throw new UserError('user_not_found');
      }
      if (
        target.updatedAt.getTime() !==
        new Date(input.expectedUpdatedAt).getTime()
      ) {
        throw new UserError('user_profile_stale');
      }

      const role = await this.administrationRepository.findAssignableRole(
        manager,
        input.roleCode,
      );
      if (!role) {
        throw new UserError('user_role_not_found');
      }
      const previousRole = target.role.code;
      const roleChanged = previousRole !== role.code;
      if (actor.userId === targetUserId && roleChanged) {
        throw new UserError('user_own_role_forbidden');
      }
      if (
        roleChanged &&
        (target.role.code === 'administrator' || role.code === 'administrator')
      ) {
        this.requireCapability(freshActor, Capability.UserAssignAdministrator);
      }
      const emailChanged = target.email !== email;
      if (
        emailChanged &&
        (await this.administrationRepository.emailIsReserved(manager, email))
      ) {
        throw new UserError('user_email_reserved');
      }
      if (
        target.role.code === 'administrator' &&
        role.code !== 'administrator' &&
        (await this.administrationRepository.countOtherActiveAdministrators(
          manager,
          targetUserId,
        )) === 0
      ) {
        throw new UserError('user_last_administrator');
      }

      const changedFields = changedProfileFields(target, {
        ...profile,
        email,
        roleCode: role.code,
      });
      const updatedAt = new Date(
        Math.max(Date.now(), target.updatedAt.getTime() + 1),
      );
      await this.administrationRepository.updateLockedProfile(manager, target, {
        ...profile,
        email,
        role,
        updatedAt,
        authVersion: target.authVersion + (emailChanged ? 1 : 0),
      });
      if (emailChanged) {
        await this.sessions.revokeAllForLockedUser(
          manager,
          targetUserId,
          updatedAt,
          'token_revoked',
        );
      }
      await this.audit.append(
        roleChanged
          ? {
              action: 'user.role_changed',
              payloadVersion: 1,
              resourceId: String(targetUserId),
              details: { previousRole, newRole: role.code, changedFields },
            }
          : {
              action: 'user.profile_updated',
              payloadVersion: 1,
              resourceId: String(targetUserId),
              details: {
                changedFields: changedFields.filter(
                  (field) => field !== 'role',
                ),
              },
            },
        actor,
        manager,
      );
    });

    return this.findManagedUserOrThrow(targetUserId);
  }

  block(
    actor: AdministrationActor,
    targetUserId: number,
    reason: string,
  ): Promise<ManagedUserRecord> {
    return this.changeStatus(actor, targetUserId, 'disabled', reason);
  }

  unblock(
    actor: AdministrationActor,
    targetUserId: number,
    reason: string,
  ): Promise<ManagedUserRecord> {
    return this.changeStatus(actor, targetUserId, 'active', reason);
  }

  async resetPassword(
    actor: AdministrationActor,
    targetUserId: number,
    reason?: string,
  ): Promise<ResetManagedPasswordResult> {
    this.rejectSelfAction(actor, targetUserId);
    const credential = await this.createTemporaryCredential();

    await this.administrationRepository.withTransaction(async (manager) => {
      const users = await this.administrationRepository.lockUsers(manager, [
        actor.userId,
        targetUserId,
      ]);
      const freshActor = users.find((user) => user.userId === actor.userId);
      const target = users.find((user) => user.userId === targetUserId);
      this.requireCapability(freshActor, Capability.UserResetPassword);
      if (!target) {
        throw new UserError('user_not_found');
      }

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
      await this.audit.append(
        {
          action: 'user.password_reset',
          payloadVersion: 1,
          resourceId: String(targetUserId),
          ...(reason ? { reason } : {}),
          details: {},
        },
        actor,
        manager,
      );
    });

    return {
      userId: targetUserId,
      temporaryPassword: credential.password,
      temporaryPasswordExpiresAt: credential.expiresAt,
    };
  }

  async resetMfa(
    actor: AdministrationActor,
    targetUserId: number,
    reason: string,
  ): Promise<void> {
    this.rejectSelfAction(actor, targetUserId);
    await this.administrationRepository.withTransaction(async (manager) => {
      const users = await this.administrationRepository.lockUsers(manager, [
        actor.userId,
        targetUserId,
      ]);
      const freshActor = users.find((user) => user.userId === actor.userId);
      const target = users.find((user) => user.userId === targetUserId);
      this.requireCapability(freshActor, Capability.UserResetMfa);
      if (!target) {
        throw new UserError('user_not_found');
      }

      await this.mfaLifecycle.retireAndInvalidateLockedUser(
        manager,
        targetUserId,
      );
      await this.audit.append(
        {
          action: 'user.mfa_reset',
          payloadVersion: 1,
          resourceId: String(targetUserId),
          reason,
          details: {},
        },
        actor,
        manager,
      );
    });
    this.authenticationEvents.emit({
      type: 'mfa-disabled',
      userId: String(targetUserId),
    });
  }

  async revokeSession(
    actor: AdministrationActor,
    targetUserId: number,
    sessionUuid: string,
  ): Promise<void> {
    this.rejectSelfAction(actor, targetUserId);
    await this.administrationRepository.withTransaction(async (manager) => {
      const users = await this.administrationRepository.lockUsers(manager, [
        actor.userId,
        targetUserId,
      ]);
      const freshActor = users.find((user) => user.userId === actor.userId);
      const target = users.find((user) => user.userId === targetUserId);
      this.requireCapability(freshActor, Capability.UserSessionRevoke);
      if (!target) {
        throw new UserError('user_not_found');
      }
      const revoked = await this.sessions.revokeForLockedUser(
        manager,
        targetUserId,
        sessionUuid,
        new Date(),
        'token_revoked',
      );
      if (!revoked) {
        throw new SessionError('session_not_found');
      }
      await this.audit.append(
        {
          action: 'user.session_revoked',
          payloadVersion: 1,
          resourceId: String(targetUserId),
          details: { sessionUuid },
        },
        actor,
        manager,
      );
    });
  }

  private async changeStatus(
    actor: AdministrationActor,
    targetUserId: number,
    status: 'active' | 'disabled',
    reason: string,
  ): Promise<ManagedUserRecord> {
    this.rejectSelfAction(actor, targetUserId);
    await this.administrationRepository.withTransaction(async (manager) => {
      await this.administrationRepository.lockAdministratorRoster(manager);
      const users = await this.administrationRepository.lockUsers(manager, [
        actor.userId,
        targetUserId,
      ]);
      const freshActor = users.find((user) => user.userId === actor.userId);
      const target = users.find((user) => user.userId === targetUserId);
      this.requireCapability(freshActor, Capability.UserBlock);
      if (!target) {
        throw new UserError('user_not_found');
      }
      if (target.status === 'locked') {
        throw new UserError('user_security_locked');
      }
      if (target.status === status) {
        throw new UserError('user_status_unchanged');
      }
      if (
        status === 'disabled' &&
        target.role.code === 'administrator' &&
        (await this.administrationRepository.countOtherActiveAdministrators(
          manager,
          targetUserId,
        )) === 0
      ) {
        throw new UserError('user_last_administrator');
      }

      const changedAt = new Date();
      await this.administrationRepository.setLockedStatus(
        manager,
        target,
        status,
        changedAt,
      );
      if (status === 'disabled') {
        await this.sessions.revokeAllForLockedUser(
          manager,
          targetUserId,
          changedAt,
          'account_disabled',
        );
      }
      await this.audit.append(
        {
          action: status === 'disabled' ? 'user.blocked' : 'user.unblocked',
          payloadVersion: 1,
          resourceId: String(targetUserId),
          reason,
          details: {},
        },
        actor,
        manager,
      );
    });
    return this.findManagedUserOrThrow(targetUserId);
  }

  private rejectSelfAction(
    actor: AdministrationActor,
    targetUserId: number,
  ): void {
    if (actor.userId === targetUserId) {
      throw new UserError('user_self_target_forbidden');
    }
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
      throw new UserError('user_permission_denied');
    }
  }

  private async findManagedUserOrThrow(
    userId: number,
  ): Promise<ManagedUserRecord> {
    const user = await this.administrationRepository.findManagedUser(userId);
    if (!user) {
      throw new UserError('user_not_found');
    }
    return user;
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

function changedProfileFields(
  user: UserEntity,
  input: {
    firstName: string;
    middleName: string;
    lastName: string;
    email: string;
    roleCode: RoleCode;
  },
): UserChangedField[] {
  return [
    user.firstName !== input.firstName ? 'firstName' : null,
    user.middleName !== input.middleName ? 'middleName' : null,
    user.lastName !== input.lastName ? 'lastName' : null,
    user.email !== input.email ? 'email' : null,
    user.role.code !== input.roleCode ? 'role' : null,
  ].filter((field): field is UserChangedField => field !== null);
}
