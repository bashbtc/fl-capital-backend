import {
  Injectable,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { AuthenticationEvents } from '@nestjs/authentication';
import { metrics } from '@opentelemetry/api';
import type { Subscription } from 'rxjs';

@Injectable()
export class AuthenticationTelemetryService
  implements OnModuleInit, OnModuleDestroy
{
  private readonly meter = metrics.getMeter('flcapital.authentication');
  private readonly signInSuccess = this.meter.createCounter(
    'auth.sign_in.success',
  );
  private readonly signInFailure = this.meter.createCounter(
    'auth.sign_in.failure',
  );
  private readonly refreshSuccess = this.meter.createCounter(
    'auth.refresh.success',
  );
  private readonly refreshFailure = this.meter.createCounter(
    'auth.refresh.failure',
  );
  private readonly refreshReuse =
    this.meter.createCounter('auth.refresh.reuse');
  private readonly mfaFailure = this.meter.createCounter('auth.mfa.failure');
  private readonly mfaLockout = this.meter.createCounter('auth.mfa.lockout');
  private readonly sessionRevocation = this.meter.createCounter(
    'auth.session.revocation',
  );
  private subscription: Subscription | null = null;

  constructor(private readonly events: AuthenticationEvents) {}

  onModuleInit(): void {
    this.subscription = this.events.events$.subscribe((event) => {
      if (event.type === 'refresh-token-reused') {
        this.refreshReuse.add(1);
      }

      if (event.type === 'mfa-failed') {
        this.mfaFailure.add(1);
        if (event.locked) {
          this.mfaLockout.add(1);
        }
      }
    });
  }

  onModuleDestroy(): void {
    this.subscription?.unsubscribe();
    this.subscription = null;
  }

  recordSignInSuccess(): void {
    this.signInSuccess.add(1);
  }

  recordSignInFailure(): void {
    this.signInFailure.add(1);
  }

  recordRefreshSuccess(): void {
    this.refreshSuccess.add(1);
  }

  recordRefreshFailure(): void {
    this.refreshFailure.add(1);
  }

  recordSessionRevocation(): void {
    this.sessionRevocation.add(1);
  }
}
