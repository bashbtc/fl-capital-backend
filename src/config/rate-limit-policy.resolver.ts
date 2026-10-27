import { Inject, Injectable, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { authConfig, type RegisteredAuthConfig } from '../auth/auth.config.js';
import { appConfig, type RegisteredAppConfig } from './app.config.js';
import {
  RATE_LIMIT_POLICY_KEY,
  type RateLimitPolicy,
} from './rate-limit-policy.decorator.js';

@Injectable()
export class RateLimitPolicyResolver {
  constructor(
    @Inject(appConfig.KEY) private readonly app: RegisteredAppConfig,
    @Inject(authConfig.KEY) private readonly auth: RegisteredAuthConfig,
    private readonly reflector: Reflector,
  ) {}

  limit(context: ExecutionContext): number {
    const policy = this.reflector.getAllAndOverride<RateLimitPolicy>(
      RATE_LIMIT_POLICY_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (policy === 'signIn') {
      return this.auth.rateLimit.signInPerMinute;
    }
    if (policy === 'refresh') {
      return this.auth.rateLimit.refreshPerMinute;
    }
    if (policy === 'mfaSetup') {
      return this.auth.rateLimit.mfaSetupPerMinute;
    }
    return this.app.defaultRateLimitPerMinute;
  }
}
