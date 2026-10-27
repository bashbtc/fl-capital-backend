import { SetMetadata } from '@nestjs/common';

export const RATE_LIMIT_POLICY_KEY = 'flcapital:rate-limit-policy';
export const RATE_LIMIT_POLICIES = ['signIn', 'refresh', 'mfaSetup'] as const;
export type RateLimitPolicy = (typeof RATE_LIMIT_POLICIES)[number];

export const RateLimit = (policy: RateLimitPolicy): MethodDecorator =>
  SetMetadata(RATE_LIMIT_POLICY_KEY, policy);
