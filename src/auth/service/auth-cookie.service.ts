import { Inject, Injectable } from '@nestjs/common';
import type { Request, Response } from 'express';
import { authConfig, type RegisteredAuthConfig } from '../auth.config.js';
import { ACCESS_COOKIE_NAME, REFRESH_COOKIE_NAME } from '../auth.constants.js';

function parseCookie(header: string | undefined, name: string): string | null {
  if (!header) {
    return null;
  }

  for (const item of header.split(';')) {
    const separator = item.indexOf('=');
    if (separator < 0 || item.slice(0, separator).trim() !== name) {
      continue;
    }

    try {
      return decodeURIComponent(item.slice(separator + 1).trim());
    } catch {
      return null;
    }
  }

  return null;
}

@Injectable()
export class AuthCookieService {
  private readonly secure: boolean;
  private readonly refreshTokenMs: number;

  constructor(@Inject(authConfig.KEY) config: RegisteredAuthConfig) {
    this.secure = config.cookieSecure;
    this.refreshTokenMs = config.refresh.tokenSeconds * 1000;
  }

  access(request: Request): string | null {
    return parseCookie(request.headers.cookie, ACCESS_COOKIE_NAME);
  }

  refresh(request: Request): string | null {
    return parseCookie(request.headers.cookie, REFRESH_COOKIE_NAME);
  }

  set(
    response: Response,
    tokens: { accessToken: string; refreshToken: string; expiresIn: number },
    familyExpiresAt: Date,
  ): void {
    const common = {
      httpOnly: true,
      secure: this.secure,
      sameSite: 'lax' as const,
      path: '/',
    };
    const remainingFamilyMs = Math.max(
      0,
      familyExpiresAt.getTime() - Date.now(),
    );

    response.setHeader('Cache-Control', 'no-store');
    response.cookie(ACCESS_COOKIE_NAME, tokens.accessToken, {
      ...common,
      maxAge: tokens.expiresIn * 1000,
    });
    response.cookie(REFRESH_COOKIE_NAME, tokens.refreshToken, {
      ...common,
      maxAge: Math.min(this.refreshTokenMs, remainingFamilyMs),
    });
  }

  setAccessOnly(
    response: Response,
    token: { accessToken: string; expiresIn: number },
  ): void {
    const common = this.commonOptions();

    response.setHeader('Cache-Control', 'no-store');
    response.cookie(ACCESS_COOKIE_NAME, token.accessToken, {
      ...common,
      maxAge: token.expiresIn * 1000,
    });
    response.clearCookie(REFRESH_COOKIE_NAME, common);
  }

  clear(response: Response): void {
    const options = this.commonOptions();

    response.setHeader('Cache-Control', 'no-store');
    response.clearCookie(ACCESS_COOKIE_NAME, options);
    response.clearCookie(REFRESH_COOKIE_NAME, options);
  }

  private commonOptions() {
    return {
      httpOnly: true,
      secure: this.secure,
      sameSite: 'lax' as const,
      path: '/',
    };
  }
}
