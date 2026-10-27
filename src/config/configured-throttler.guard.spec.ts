import type { ExecutionContext } from '@nestjs/common';
import { ConfiguredThrottlerGuard } from './configured-throttler.guard.js';

describe('ConfiguredThrottlerGuard', () => {
  it('replaces the default limit with the resolved route policy', async () => {
    const response = { setHeader: vi.fn() };
    const context = {
      getHandler: vi.fn().mockReturnValue(() => undefined),
      getClass: vi.fn().mockReturnValue(class Controller {}),
      switchToHttp: () => ({
        getRequest: () => ({ ip: '127.0.0.1', headers: {} }),
        getResponse: () => response,
      }),
    } as unknown as ExecutionContext;
    const storage = {
      increment: vi.fn().mockResolvedValue({
        totalHits: 1,
        timeToExpire: 60,
        isBlocked: false,
        timeToBlockExpire: 0,
      }),
    };
    const guard = new ConfiguredThrottlerGuard(
      [{ name: 'default', ttl: 60_000, limit: 120 }],
      storage as never,
      { getAllAndOverride: vi.fn() } as never,
      { limit: vi.fn().mockReturnValue(5) } as never,
    );
    await guard.onModuleInit();

    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(storage.increment).toHaveBeenCalledWith(
      expect.any(String),
      60_000,
      5,
      60_000,
      'default',
    );
    expect(response.setHeader).toHaveBeenCalledWith('X-RateLimit-Limit', 5);
  });
});
