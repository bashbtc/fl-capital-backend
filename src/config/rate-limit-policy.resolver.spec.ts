import type { ExecutionContext } from '@nestjs/common';
import { RateLimitPolicyResolver } from './rate-limit-policy.resolver.js';

describe('RateLimitPolicyResolver', () => {
  const app = { defaultRateLimitPerMinute: 120 };
  const auth = {
    rateLimit: {
      signInPerMinute: 5,
      refreshPerMinute: 30,
      mfaSetupPerMinute: 10,
    },
  };

  it.each([
    ['signIn', 5],
    ['refresh', 30],
    ['mfaSetup', 10],
    [undefined, 120],
  ])('maps the %s policy to %d requests per minute', (policy, expected) => {
    const reflector = { getAllAndOverride: vi.fn().mockReturnValue(policy) };
    const resolver = new RateLimitPolicyResolver(
      app as never,
      auth as never,
      reflector as never,
    );
    const context = {
      getHandler: vi.fn(),
      getClass: vi.fn(),
    } as unknown as ExecutionContext;

    expect(resolver.limit(context)).toBe(expected);
    expect(reflector.getAllAndOverride).toHaveBeenCalledWith(
      'flcapital:rate-limit-policy',
      [context.getHandler(), context.getClass()],
    );
  });
});
