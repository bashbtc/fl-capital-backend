import { safeErrorDetails } from '../../errors/application-error.js';
import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { MfaFailureRepository } from '../../auth/repository/mfa-failure.repository.js';
import { SessionRetentionRepository } from '../repository/session-retention.repository.js';
import {
  sessionsConfig,
  type RegisteredSessionsConfig,
} from '../sessions.config.js';

const CLEANUP_BATCH_SIZE = 100;

export interface AuthenticationCleanupResult {
  sessionAggregatesSoftDeleted: number;
  mfaFailuresSoftDeleted: number;
}

@Injectable()
export class SessionCleanupService
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(SessionCleanupService.name);
  private readonly retentionDays: number;
  private readonly intervalMs: number;
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly retention: SessionRetentionRepository,
    private readonly mfaFailures: MfaFailureRepository,
    @Inject(sessionsConfig.KEY) config: RegisteredSessionsConfig,
  ) {
    this.retentionDays = config.retentionDays;
    this.intervalMs = config.cleanupIntervalSeconds * 1000;
  }

  onApplicationBootstrap(): void {
    this.timer = setInterval(() => void this.runSafely(), this.intervalMs);
    this.timer.unref();
  }

  onApplicationShutdown(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  async run(): Promise<AuthenticationCleanupResult> {
    const [sessionAggregatesSoftDeleted, mfaFailuresSoftDeleted] =
      await Promise.all([
        this.retention.softDeleteExpiredAggregates(
          this.retentionDays,
          CLEANUP_BATCH_SIZE,
        ),
        this.mfaFailures.softDeleteExpiredBatch(
          24 * 60 * 60 * 1000,
          CLEANUP_BATCH_SIZE,
        ),
      ]);

    return { sessionAggregatesSoftDeleted, mfaFailuresSoftDeleted };
  }

  private async runSafely(): Promise<void> {
    try {
      const softDeleted = await this.run();

      if (
        softDeleted.sessionAggregatesSoftDeleted > 0 ||
        softDeleted.mfaFailuresSoftDeleted > 0
      ) {
        this.logger.log(
          { softDeleted },
          'Authentication retention cleanup completed',
        );
      }
    } catch (error) {
      this.logger.error(
        safeErrorDetails(error),
        'Authentication cleanup failed',
      );
    }
  }
}
