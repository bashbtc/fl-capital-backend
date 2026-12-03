import { Logger } from '@nestjs/common';
import { SessionCleanupService } from './session-cleanup.service.js';

describe('SessionCleanupService', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('soft-deletes expired session aggregates and MFA failures in bounded batches', async () => {
    const fixture = createFixture();
    fixture.retention.softDeleteExpiredAggregates.mockResolvedValue(3);
    fixture.mfaFailures.softDeleteExpiredBatch.mockResolvedValue(2);

    await expect(fixture.service.run()).resolves.toEqual({
      sessionAggregatesSoftDeleted: 3,
      mfaFailuresSoftDeleted: 2,
    });
    expect(fixture.retention.softDeleteExpiredAggregates).toHaveBeenCalledWith(
      90,
      100,
    );
    expect(fixture.mfaFailures.softDeleteExpiredBatch).toHaveBeenCalledWith(
      24 * 60 * 60 * 1_000,
      100,
    );
  });

  it('runs on its configured interval and stops during shutdown', async () => {
    vi.useFakeTimers();
    const fixture = createFixture();
    const log = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => {});
    fixture.retention.softDeleteExpiredAggregates.mockResolvedValue(1);
    fixture.mfaFailures.softDeleteExpiredBatch.mockResolvedValue(0);

    fixture.service.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(5_000);

    expect(
      fixture.retention.softDeleteExpiredAggregates,
    ).toHaveBeenCalledOnce();
    expect(log).toHaveBeenCalledWith(
      {
        softDeleted: {
          sessionAggregatesSoftDeleted: 1,
          mfaFailuresSoftDeleted: 0,
        },
      },
      'Authentication retention cleanup completed',
    );

    fixture.service.onApplicationShutdown();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(
      fixture.retention.softDeleteExpiredAggregates,
    ).toHaveBeenCalledOnce();
  });

  it('suppresses no-op logs and contains scheduled cleanup failures', async () => {
    const fixture = createFixture();
    const log = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => {});
    const error = vi
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => {});
    const safely = fixture.service as unknown as {
      runSafely(): Promise<void>;
    };

    fixture.retention.softDeleteExpiredAggregates.mockResolvedValue(0);
    fixture.mfaFailures.softDeleteExpiredBatch.mockResolvedValue(0);
    await safely.runSafely();
    expect(log).not.toHaveBeenCalled();

    const cleanupError = new Error('database unavailable');
    fixture.retention.softDeleteExpiredAggregates.mockRejectedValue(
      cleanupError,
    );
    await expect(safely.runSafely()).resolves.toBeUndefined();
    expect(error).toHaveBeenCalledWith(
      { errorCode: 'internal_error' },
      'Authentication cleanup failed',
    );

    fixture.service.onApplicationShutdown();
  });
});

function createFixture() {
  const retention = {
    softDeleteExpiredAggregates: vi.fn(),
  };
  const mfaFailures = {
    softDeleteExpiredBatch: vi.fn(),
  };
  const service = new SessionCleanupService(
    retention as never,
    mfaFailures as never,
    {
      retentionDays: 90,
      cleanupIntervalSeconds: 5,
    } as never,
  );

  return { service, retention, mfaFailures };
}
