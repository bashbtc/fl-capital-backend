import { ImpersonationError } from '../impersonation.errors.js';
import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { EntityManager } from 'typeorm';
import type { AuthPrincipal } from '../../auth/auth.types.js';
import { isMfaAuthentication } from '../../auth/authentication-method.js';
import { AuditWriter } from '../../audit/service/audit-writer.service.js';
import { AuditContextFactory } from '../../audit/service/audit-context.factory.js';
import {
  ImpersonationRepository,
  type LockedImpersonation,
} from '../repository/impersonation.repository.js';
import {
  IMPERSONATION_LIFETIME_MS,
  type ImpersonationAccessMode,
  type ImpersonationContext,
  type ImpersonationEndReason,
} from '../impersonation.js';

@Injectable()
export class ImpersonationService
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private timer: NodeJS.Timeout | null = null;
  private cleanupRunning = false;
  private readonly logger = new Logger(ImpersonationService.name);
  constructor(
    private readonly repository: ImpersonationRepository,
    private readonly audit: AuditWriter,
    private readonly contexts: AuditContextFactory,
  ) {}

  onApplicationBootstrap(): void {
    this.timer = setInterval(
      () =>
        void this.runCleanup().catch(() =>
          this.logger.error('Impersonation lifecycle cleanup failed'),
        ),
      30_000,
    );
    this.timer.unref();
  }
  onApplicationShutdown(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  async start(
    principal: AuthPrincipal,
    targetUserId: number,
    requestId: string,
  ): Promise<AuthPrincipal> {
    if (
      principal.role.code !== 'administrator' ||
      !isMfaAuthentication(principal.authenticationMethods) ||
      principal.impersonation
    )
      throw new ImpersonationError('impersonation_administrator_required');
    return this.repository.withSession(
      principal.userId,
      principal.sessionUuid,
      targetUserId,
      async (manager, locked) => {
        if (locked.mode)
          throw new ImpersonationError('impersonation_already_active');
        const { actor, target, session, family } = locked;
        if (!this.actorEligible(locked) || !actor || !session || !family)
          throw new ImpersonationError('impersonation_actor_ineligible');
        if (
          !target ||
          target.deletedAt ||
          target.userId === actor.userId ||
          target.role.code !== 'user' ||
          target.role.deletedAt ||
          target.status !== 'active' ||
          target.mustChangePassword
        )
          throw new ImpersonationError('impersonation_target_ineligible');
        const createdAt = new Date();
        const mode = await this.repository.create(manager, {
          actorUserId: actor.userId,
          targetUserId: target.userId,
          actorSessionUuid: principal.sessionUuid,
          actorAuthVersion: actor.authVersion,
          targetAuthVersion: target.authVersion,
          createdAt,
          expiresAt: new Date(
            Math.min(
              createdAt.getTime() + IMPERSONATION_LIFETIME_MS,
              session.expiresAt.getTime(),
              family.expiresAt.getTime(),
            ),
          ),
        });
        locked.mode = mode;
        const effective = this.effective(principal, locked);
        await this.audit.append(
          {
            action: 'impersonation.started',
            payloadVersion: 1,
            resourceId: String(target.userId),
            details: { initiatingAdministratorId: actor.userId },
          },
          this.contexts.fromUser(effective, requestId),
          manager,
        );
        return effective;
      },
    );
  }

  async resolve(
    principal: AuthPrincipal,
    access: ImpersonationAccessMode | undefined,
    requestId: string,
    expectedContext?: string,
  ): Promise<AuthPrincipal> {
    if (!(await this.repository.pending(principal.sessionUuid))) {
      this.checkExpectedContext(expectedContext, undefined);
      return principal;
    }
    const result = await this.repository.withSession(
      principal.userId,
      principal.sessionUuid,
      undefined,
      async (manager, locked) => {
        await this.revalidate(manager, locked, requestId);
        return locked.mode ? this.effective(principal, locked) : principal;
      },
    );
    this.checkExpectedContext(
      expectedContext,
      result.impersonation?.sessionUuid,
    );
    if (!result.impersonation || access === 'control') return principal;
    if (access === 'identity') return result;
    if (result.impersonation.ended)
      throw new ImpersonationError('impersonation_inactive');
    if (access !== 'read')
      throw new ImpersonationError('impersonation_operation_forbidden');
    return result;
  }

  async end(
    principal: Pick<AuthPrincipal, 'userId' | 'sessionUuid'>,
    requestId: string,
    reason: 'manual' | 'sign_out' = 'manual',
  ): Promise<void> {
    await this.repository.withSession(
      principal.userId,
      principal.sessionUuid,
      undefined,
      async (manager, locked) => {
        if (!locked.mode) return;
        await this.revalidate(manager, locked, requestId);
        if (!locked.mode.endedAt)
          await this.close(manager, locked, reason, requestId);
        locked.mode.returnedAt = new Date();
        await this.repository.save(manager, locked.mode);
      },
    );
  }

  async sessionRead<T>(
    principal: AuthPrincipal,
    requestId: string,
    load: (manager: EntityManager) => Promise<T>,
  ): Promise<T> {
    const mode = principal.impersonation;
    if (!mode) throw new ImpersonationError('impersonation_context_required');
    const result = await this.repository.withSession(
      mode.actorUserId,
      principal.sessionUuid,
      undefined,
      async (manager, locked) => {
        await this.revalidate(manager, locked, requestId);
        if (
          !locked.mode ||
          locked.mode.endedAt ||
          locked.mode.impersonationSessionId !== mode.sessionUuid ||
          locked.mode.targetUserId !== principal.userId
        )
          return { allowed: false as const };
        const value = await load(manager);
        await this.audit.append(
          {
            action: 'session.listed',
            payloadVersion: 1,
            resourceId: String(principal.userId),
            details: {},
          },
          this.contexts.fromUser(principal, requestId),
          manager,
        );
        return { allowed: true as const, value };
      },
    );
    if (!result.allowed) throw new ImpersonationError('impersonation_inactive');
    return result.value;
  }

  async runCleanup(): Promise<void> {
    if (this.cleanupRunning) return;
    this.cleanupRunning = true;
    try {
      let after: string | undefined;
      while (true) {
        const batch = await this.repository.activeBatch(after);
        for (const mode of batch)
          await this.repository.withSession(
            mode.actorUserId,
            mode.actorSessionUuid,
            undefined,
            (manager, locked) => this.revalidate(manager, locked, randomUUID()),
          );
        if (batch.length < 100) break;
        after = batch.at(-1)!.impersonationSessionId;
      }
    } finally {
      this.cleanupRunning = false;
    }
  }

  private checkExpectedContext(
    expected: string | undefined,
    actual: string | undefined,
  ): void {
    if (expected && expected !== actual)
      throw new ImpersonationError('impersonation_context_changed');
  }

  private actorEligible({
    actor,
    session,
    family,
  }: LockedImpersonation): boolean {
    const now = new Date();
    return Boolean(
      actor &&
      !actor.deletedAt &&
      actor.status === 'active' &&
      !actor.mustChangePassword &&
      actor.role.code === 'administrator' &&
      !actor.role.deletedAt &&
      session &&
      !session.revokedAt &&
      session.expiresAt > now &&
      session.authVersion === actor.authVersion &&
      isMfaAuthentication(session.authenticationMethods) &&
      family &&
      !family.revokedAt &&
      family.expiresAt > now,
    );
  }

  private async revalidate(
    manager: EntityManager,
    locked: LockedImpersonation,
    requestId: string,
  ): Promise<void> {
    const { mode, actor, target } = locked;
    if (!mode || mode.endedAt) return;
    const reason =
      !this.actorEligible(locked) ||
      !actor ||
      actor.authVersion !== mode.actorAuthVersion ||
      !target ||
      target.deletedAt ||
      target.role.code !== 'user' ||
      target.role.deletedAt ||
      target.status !== 'active' ||
      target.mustChangePassword ||
      target.authVersion !== mode.targetAuthVersion
        ? 'revoked'
        : mode.expiresAt <= new Date()
          ? 'expired'
          : null;
    if (reason) await this.close(manager, locked, reason, requestId);
  }

  private async close(
    manager: EntityManager,
    locked: LockedImpersonation,
    reason: ImpersonationEndReason,
    requestId: string,
  ): Promise<void> {
    const mode = locked.mode!;
    const automatic = reason === 'expired' || reason === 'revoked';
    const context = automatic
      ? this.contexts.fromImpersonationSystem(
          mode.targetUserId,
          mode.actorSessionUuid,
          mode.impersonationSessionId,
          requestId,
        )
      : this.contexts.fromUser(
          {
            userId: mode.targetUserId,
            sessionUuid: mode.actorSessionUuid,
            impersonation: this.descriptor(locked),
          },
          requestId,
        );
    mode.endedAt = new Date();
    mode.endReason = reason;
    await this.repository.save(manager, mode);
    if (reason === 'expired' || reason === 'revoked') {
      await this.audit.append(
        {
          action:
            reason === 'expired'
              ? 'impersonation.expired'
              : 'impersonation.revoked',
          payloadVersion: 1,
          resourceId: String(mode.targetUserId),
          details: { initiatingAdministratorId: mode.actorUserId },
        },
        context,
        manager,
      );
    } else {
      await this.audit.append(
        {
          action: 'impersonation.ended',
          payloadVersion: 1,
          resourceId: String(mode.targetUserId),
          details: {
            initiatingAdministratorId: mode.actorUserId,
            endReason: reason,
          },
        },
        context,
        manager,
      );
    }
  }

  private descriptor(locked: LockedImpersonation): ImpersonationContext {
    const mode = locked.mode!;
    return {
      sessionUuid: mode.impersonationSessionId,
      actorUserId: mode.actorUserId,
      actorEmail: locked.actor?.email ?? '',
      targetUserId: mode.targetUserId,
      targetEmail: locked.target?.email ?? '',
      expiresAt: mode.expiresAt.toISOString(),
      ended: Boolean(mode.endedAt),
    };
  }
  private effective(
    principal: AuthPrincipal,
    locked: LockedImpersonation,
  ): AuthPrincipal {
    const target = locked.target;
    return {
      ...principal,
      ...(target
        ? {
            userId: target.userId,
            email: target.email,
            role: {
              roleId: target.role.roleId,
              code: target.role.code,
              name: target.role.name,
            },
          }
        : {}),
      impersonation: this.descriptor(locked),
    };
  }
}
