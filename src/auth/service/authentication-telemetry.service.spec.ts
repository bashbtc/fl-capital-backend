import { Subject } from 'rxjs';
import { AuthenticationTelemetryService } from './authentication-telemetry.service.js';

describe('AuthenticationTelemetryService', () => {
  it('records direct counters and security events, then unsubscribes', () => {
    const events$ = new Subject<Record<string, unknown>>();
    const service = new AuthenticationTelemetryService({ events$ } as never);
    const counters = {
      signInSuccess: counter(service, 'signInSuccess'),
      signInFailure: counter(service, 'signInFailure'),
      refreshSuccess: counter(service, 'refreshSuccess'),
      refreshFailure: counter(service, 'refreshFailure'),
      refreshReuse: counter(service, 'refreshReuse'),
      mfaFailure: counter(service, 'mfaFailure'),
      mfaLockout: counter(service, 'mfaLockout'),
      sessionRevocation: counter(service, 'sessionRevocation'),
    };

    service.onModuleInit();
    service.recordSignInSuccess();
    service.recordSignInFailure();
    service.recordRefreshSuccess();
    service.recordRefreshFailure();
    service.recordSessionRevocation();
    events$.next({ type: 'refresh-token-reused' });
    events$.next({ type: 'mfa-failed', locked: false });
    events$.next({ type: 'mfa-failed', locked: true });
    events$.next({ type: 'sign-in' });

    expect(counters.signInSuccess).toHaveBeenCalledWith(1);
    expect(counters.signInFailure).toHaveBeenCalledWith(1);
    expect(counters.refreshSuccess).toHaveBeenCalledWith(1);
    expect(counters.refreshFailure).toHaveBeenCalledWith(1);
    expect(counters.sessionRevocation).toHaveBeenCalledWith(1);
    expect(counters.refreshReuse).toHaveBeenCalledOnce();
    expect(counters.mfaFailure).toHaveBeenCalledTimes(2);
    expect(counters.mfaLockout).toHaveBeenCalledOnce();

    service.onModuleDestroy();
    events$.next({ type: 'refresh-token-reused' });
    expect(counters.refreshReuse).toHaveBeenCalledOnce();
    service.onModuleDestroy();
  });
});

function counter(service: AuthenticationTelemetryService, name: string) {
  const add = vi.fn();
  const target = service as unknown as Record<
    string,
    { add: (value: number) => void }
  >;
  target[name] = { add };
  return add;
}
