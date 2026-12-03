import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { AuditEventRegistry } from '../audit-event.registry.js';
import type { AuditContext, AuditEventInput } from '../audit.types.js';
import { AuditRepository } from '../repository/audit.repository.js';
import { assertTrustedAuditContext } from './audit-context.factory.js';

@Injectable()
export class AuditWriter {
  constructor(
    private readonly registry: AuditEventRegistry,
    private readonly repository: AuditRepository,
  ) {}

  async append(
    event: AuditEventInput,
    context: AuditContext,
    manager: EntityManager,
  ): Promise<void> {
    if (!manager?.queryRunner?.isTransactionActive)
      throw new Error('Audit requires an active business transaction');
    assertTrustedAuditContext(context);
    const validated = this.registry.validate(event, context.actorKind);
    await this.repository.append(manager, {
      ...validated,
      actorKind: context.actorKind,
      actorId: context.actorId,
      actorUserId: context.userId,
      effectiveUserId: context.effectiveUserId,
      actorSessionUuid: context.sessionUuid,
      impersonationSessionUuid: context.impersonationSessionUuid,
      requestId: context.requestId,
    });
  }
}
