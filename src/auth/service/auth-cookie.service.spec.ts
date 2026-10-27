import type { Request, Response } from 'express';
import { AuthCookieService } from './auth-cookie.service.js';

describe('AuthCookieService', () => {
  const config = {
    cookieSecure: true,
    refresh: { tokenSeconds: 3_600, familySeconds: 7_200 },
  };

  it('reads only the fixed access and refresh cookie names', () => {
    const service = new AuthCookieService(config as never);
    const request = {
      headers: {
        cookie:
          'ignored=x; flcapital_access=access%20value; flcapital_refresh=refresh',
      },
    } as Request;

    expect(service.access(request)).toBe('access value');
    expect(service.refresh(request)).toBe('refresh');
    expect(
      service.access({
        headers: { cookie: 'flcapital_access=%ZZ' },
      } as Request),
    ).toBeNull();
    expect(service.refresh({ headers: {} } as Request)).toBeNull();
    expect(
      service.access({
        headers: { cookie: 'flcapital_refresh=refresh' },
      } as Request),
    ).toBeNull();
  });

  it('sets secure host-only cookies within token and family lifetimes', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
    const service = new AuthCookieService(config as never);
    const response = responseDouble();

    service.set(
      response.value,
      { accessToken: 'access', refreshToken: 'refresh', expiresIn: 600 },
      new Date('2026-01-01T00:30:00Z'),
    );

    expect(response.setHeader).toHaveBeenCalledWith(
      'Cache-Control',
      'no-store',
    );
    expect(response.cookie).toHaveBeenNthCalledWith(
      1,
      'flcapital_access',
      'access',
      expect.objectContaining({
        httpOnly: true,
        secure: true,
        sameSite: 'lax',
        path: '/',
        maxAge: 600_000,
      }),
    );
    expect(response.cookie).toHaveBeenNthCalledWith(
      2,
      'flcapital_refresh',
      'refresh',
      expect.objectContaining({ maxAge: 1_800_000 }),
    );
    vi.useRealTimers();
  });

  it('clears both cookies with their original attributes', () => {
    const service = new AuthCookieService(config as never);
    const response = responseDouble();

    service.clear(response.value);

    expect(response.clearCookie).toHaveBeenCalledTimes(2);
    expect(response.clearCookie).toHaveBeenCalledWith(
      'flcapital_access',
      expect.objectContaining({ httpOnly: true, secure: true, path: '/' }),
    );
    expect(response.clearCookie).toHaveBeenCalledWith(
      'flcapital_refresh',
      expect.any(Object),
    );
  });

  it('sets only the access cookie and clears any stale refresh cookie', () => {
    const service = new AuthCookieService(config as never);
    const response = responseDouble();

    service.setAccessOnly(response.value, {
      accessToken: 'access',
      expiresIn: 600,
    });

    expect(response.cookie).toHaveBeenCalledOnce();
    expect(response.cookie).toHaveBeenCalledWith(
      'flcapital_access',
      'access',
      expect.objectContaining({
        httpOnly: true,
        secure: true,
        sameSite: 'lax',
        path: '/',
        maxAge: 600_000,
      }),
    );
    expect(response.clearCookie).toHaveBeenCalledOnce();
    expect(response.clearCookie).toHaveBeenCalledWith(
      'flcapital_refresh',
      expect.objectContaining({ httpOnly: true, secure: true, path: '/' }),
    );
  });
});

function responseDouble() {
  const setHeader = vi.fn();
  const cookie = vi.fn();
  const clearCookie = vi.fn();
  return {
    setHeader,
    cookie,
    clearCookie,
    value: { setHeader, cookie, clearCookie } as unknown as Response,
  };
}
