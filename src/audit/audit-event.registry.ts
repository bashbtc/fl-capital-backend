import { Inject, Injectable } from '@nestjs/common';
import {
  AUDIT_ACTOR_KINDS,
  AUDIT_DEFINITIONS,
  type AuditEventDefinition,
  type AuditActorKind,
} from './audit.types.js';
import {
  auditIdentifier,
  auditKeys,
  auditObject,
  redactAuditDetails,
} from './audit-input.js';

@Injectable()
export class AuditEventRegistry {
  private readonly definitions = new Map<string, AuditEventDefinition>();

  constructor(
    @Inject(AUDIT_DEFINITIONS) definitions: readonly AuditEventDefinition[],
  ) {
    for (const definition of definitions) {
      if (
        !/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/u.test(
          auditIdentifier(definition.action, 100),
        ) ||
        !Number.isInteger(definition.payloadVersion) ||
        definition.payloadVersion < 1 ||
        definition.payloadVersion > 32767 ||
        !definition.actorKinds.length ||
        definition.actorKinds.some(
          (kind) => !AUDIT_ACTOR_KINDS.includes(kind),
        ) ||
        !['required', 'optional', 'none'].includes(definition.reason) ||
        typeof definition.parseDetails !== 'function' ||
        typeof definition.validateResourceId !== 'function'
      )
        throw new Error('Invalid audit definition');
      auditIdentifier(definition.resourceType, 100);
      const key = `${definition.action}:${definition.payloadVersion}`;
      if (this.definitions.has(key))
        throw new Error('Duplicate audit definition');
      this.definitions.set(
        key,
        Object.freeze({
          ...definition,
          actorKinds: Object.freeze([...definition.actorKinds]),
        }),
      );
    }
  }

  validate(input: unknown, actorKind: AuditActorKind) {
    const event = auditObject(input);
    auditKeys(event, [
      'action',
      'payloadVersion',
      'resourceId',
      'reason',
      'details',
    ]);
    const action = auditIdentifier(event.action, 100);
    if (!Number.isInteger(event.payloadVersion))
      throw new Error('Invalid audit payload version');
    const definition = this.definitions.get(
      `${action}:${String(event.payloadVersion)}`,
    );
    if (!definition || !definition.actorKinds.includes(actorKind))
      throw new Error('Unsupported audit event');
    const resourceId = definition.validateResourceId(event.resourceId);
    let reason: string | null = null;
    if (event.reason !== undefined) {
      if (typeof event.reason !== 'string')
        throw new Error('Invalid audit reason');
      reason = event.reason.trim();
      // PostgreSQL char_length counts Unicode code points, not grapheme clusters.
      const reasonLength = Array.from(reason).length;
      if (reasonLength < 8 || reasonLength > 500 || reason.includes('\0'))
        throw new Error('Invalid audit reason');
    }
    if (
      (definition.reason === 'required' && reason === null) ||
      (definition.reason === 'none' && reason !== null)
    )
      throw new Error('Invalid audit reason policy');
    // Bound untrusted details before recursively validating or copying them.
    let serialized: string | undefined;
    try {
      serialized = JSON.stringify(event.details);
    } catch {
      throw new Error('Invalid audit details');
    }
    if (!serialized || Buffer.byteLength(serialized, 'utf8') > 8192)
      throw new Error('Audit details size limit exceeded');
    const details = auditObject(
      redactAuditDetails(definition.parseDetails(event.details)),
    );
    if (Buffer.byteLength(JSON.stringify(details), 'utf8') > 8192)
      throw new Error('Audit details size limit exceeded');
    return {
      action,
      payloadVersion: definition.payloadVersion,
      resourceType: definition.resourceType,
      resourceId,
      reason,
      details,
    };
  }
}
