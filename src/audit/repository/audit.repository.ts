import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { AuditEventEntity } from '../entity/audit-event.entity.js';

export type NewAuditEvent = Pick<
  AuditEventEntity,
  | 'action'
  | 'payloadVersion'
  | 'actorKind'
  | 'actorId'
  | 'actorUserId'
  | 'effectiveUserId'
  | 'resourceType'
  | 'resourceId'
  | 'actorSessionUuid'
  | 'impersonationSessionUuid'
  | 'requestId'
  | 'reason'
  | 'details'
>;

@Injectable()
export class AuditRepository {
  async append(manager: EntityManager, input: NewAuditEvent): Promise<void> {
    const repository = manager.getRepository(AuditEventEntity);
    await repository.save(repository.create(input));
  }
}
