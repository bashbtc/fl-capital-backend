export const AUDIT_ACTOR_KINDS = ['user', 'system', 'service'] as const;
export type AuditActorKind = (typeof AUDIT_ACTOR_KINDS)[number];

/** Features augment this map with action -> payload version -> exact details. */
export interface AuditActionMap {}

export type AuditEventInput = {
  [A in keyof AuditActionMap]: {
    [V in keyof AuditActionMap[A]]: {
      action: A;
      payloadVersion: V;
      resourceId: string;
      reason?: string;
      details: AuditActionMap[A][V];
    };
  }[keyof AuditActionMap[A]];
}[keyof AuditActionMap];

export interface UserAuditContext {
  readonly actorKind: 'user';
  readonly actorId: string;
  readonly userId: number;
  readonly effectiveUserId: number;
  readonly sessionUuid: string;
  readonly impersonationSessionUuid: string | null;
  readonly requestId: string;
}

export interface NonhumanAuditContext {
  readonly actorKind: 'system' | 'service';
  readonly actorId: string;
  readonly userId: null;
  readonly effectiveUserId: number | null;
  readonly sessionUuid: string | null;
  readonly impersonationSessionUuid: string | null;
  readonly requestId: string;
}

export type AuditContext = UserAuditContext | NonhumanAuditContext;
export interface AuditEventDefinition {
  readonly action: string;
  readonly payloadVersion: number;
  readonly resourceType: string;
  readonly actorKinds: readonly AuditActorKind[];
  readonly reason: 'required' | 'optional' | 'none';
  readonly validateResourceId: (input: unknown) => string;
  readonly parseDetails: (input: unknown) => Record<string, unknown>;
}

export const AUDIT_DEFINITIONS = Symbol('AUDIT_DEFINITIONS');
