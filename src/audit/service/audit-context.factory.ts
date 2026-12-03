import { Injectable } from '@nestjs/common';
import type { AuthPrincipal } from '../../auth/auth.types.js';
import type {
  AuditContext,
  NonhumanAuditContext,
  UserAuditContext,
} from '../audit.types.js';
import { auditIdentifier, auditUserId, auditUuid } from '../audit-input.js';

const trustedContexts = new WeakSet<object>();

export function assertTrustedAuditContext(input: AuditContext): void {
  if (!input || !trustedContexts.has(input))
    throw new Error('Untrusted audit context');
}

@Injectable()
export class AuditContextFactory {
  fromUser(
    principal: Pick<AuthPrincipal, 'userId' | 'sessionUuid' | 'impersonation'>,
    requestId: unknown,
  ): UserAuditContext {
    const effectiveUserId = auditUserId(principal.userId);
    const mode = principal.impersonation;
    if (mode?.ended) throw new Error('Inactive impersonation context');
    if (
      mode &&
      (mode.targetUserId !== effectiveUserId ||
        mode.actorUserId === effectiveUserId)
    )
      throw new Error('Invalid impersonation identity');
    const userId = mode ? auditUserId(mode.actorUserId) : effectiveUserId;
    return this.trust({
      actorKind: 'user',
      actorId: String(userId),
      userId,
      effectiveUserId,
      sessionUuid: auditUuid(principal.sessionUuid),
      impersonationSessionUuid: mode ? auditUuid(mode.sessionUuid) : null,
      requestId: auditIdentifier(requestId, 128),
    });
  }

  fromSystem(actorId: string, requestId: string): NonhumanAuditContext {
    return this.nonhuman('system', actorId, requestId);
  }

  fromService(actorId: string, requestId: string): NonhumanAuditContext {
    return this.nonhuman('service', actorId, requestId);
  }

  fromImpersonationSystem(
    targetUserId: number,
    sessionUuid: string,
    impersonationSessionUuid: string,
    requestId: string,
  ): NonhumanAuditContext {
    return this.trust({
      actorKind: 'system',
      actorId: 'impersonation-lifecycle',
      userId: null,
      effectiveUserId: auditUserId(targetUserId),
      sessionUuid: auditUuid(sessionUuid),
      impersonationSessionUuid: auditUuid(impersonationSessionUuid),
      requestId: auditIdentifier(requestId, 128),
    });
  }

  private nonhuman(
    actorKind: 'system' | 'service',
    actorId: string,
    requestId: string,
  ): NonhumanAuditContext {
    return this.trust({
      actorKind,
      actorId: auditIdentifier(actorId, 200),
      userId: null,
      effectiveUserId: null,
      sessionUuid: null,
      impersonationSessionUuid: null,
      requestId: auditIdentifier(requestId, 128),
    });
  }

  private trust<T extends AuditContext>(context: T): T {
    Object.freeze(context);
    trustedContexts.add(context);
    return context;
  }
}
