import { SetMetadata } from '@nestjs/common';

export const IMPERSONATION_LIFETIME_MS = 15 * 60 * 1000;
export const IMPERSONATION_ACCESS = 'flcapital:impersonation-access';
export type ImpersonationAccessMode = 'identity' | 'read' | 'control';
export const ImpersonationAccess = (
  mode: ImpersonationAccessMode,
): MethodDecorator => SetMetadata(IMPERSONATION_ACCESS, mode);

export const IMPERSONATION_END_REASONS = [
  'manual',
  'sign_out',
  'expired',
  'revoked',
] as const;
export type ImpersonationEndReason = (typeof IMPERSONATION_END_REASONS)[number];

export interface ImpersonationContext {
  sessionUuid: string;
  actorUserId: number;
  actorEmail: string;
  targetUserId: number;
  targetEmail: string;
  expiresAt: string;
  ended: boolean;
}
