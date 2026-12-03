import { SessionError } from '../sessions.errors.js';
import { Inject, Injectable } from '@nestjs/common';
import {
  authenticationMethodsMatch,
  isPasswordOnlyAuthentication,
  type AuthenticationMethod,
} from '../../auth/authentication-method.js';
import type { AuthPrincipal } from '../../auth/auth.types.js';
import type { EntityManager } from 'typeorm';
import {
  IpGeolocationProvider,
  type IpLocation,
  UNKNOWN_IP_LOCATION,
} from '../../geoip/provider/ip-geolocation.provider.js';
import { UserEntity } from '../../users/entity/user.entity.js';
import { LoginSessionEntity } from '../entity/login-session.entity.js';
import type { LoginSessionActivityType } from '../login-session-activity-type.js';
import {
  SessionRepository,
  type SessionActivityCursor,
} from '../repository/session.repository.js';
import type { SessionRevokeReason } from '../session-revoke-reason.js';
import type { AdministratorSessionState } from '../repository/session.repository.js';
import {
  sessionsConfig,
  type RegisteredSessionsConfig,
} from '../sessions.config.js';
import {
  SessionClientInfoService,
  type SessionClientInfo,
} from './session-client-info.service.js';
import { SessionClientIpService } from './session-client-ip.service.js';

export interface SessionRequestMetadata {
  ipAddress?: string;
  userAgent?: string;
}

interface EncodedActivityCursor {
  at: string;
  id: number;
}

@Injectable()
export class SessionsService {
  private readonly touchIntervalMs: number;

  constructor(
    private readonly repository: SessionRepository,
    private readonly clientInfo: SessionClientInfoService,
    private readonly clientIp: SessionClientIpService,
    private readonly geolocation: IpGeolocationProvider,
    @Inject(sessionsConfig.KEY) config: RegisteredSessionsConfig,
  ) {
    this.touchIntervalMs = config.touchIntervalSeconds * 1000;
  }

  async create(
    sessionUuid: string,
    user: UserEntity,
    authenticationMethods: AuthenticationMethod[],
    metadata: SessionRequestMetadata,
  ): Promise<LoginSessionEntity> {
    const ipAddress = this.clientIp.normalize(metadata.ipAddress);
    const location = await this.locationFor(ipAddress);
    const client = this.clientInfo.parse(metadata.userAgent);
    const now = new Date();
    const result = await this.repository.openForEligibleAccount({
      sessionUuid,
      userId: user.userId,
      authVersion: user.authVersion,
      createdAt: now,
      lastSeenAt: now,
      signInIp: ipAddress,
      signInCountryCode: location.countryCode,
      signInRegion: location.region,
      signInCity: location.city,
      lastIp: ipAddress,
      lastUserAgent: client.userAgent,
      lastBrowserName: client.browserName,
      lastBrowserVersion: client.browserVersion,
      lastOsName: client.osName,
      lastOsVersion: client.osVersion,
      lastDeviceType: client.deviceType,
      lastCountryCode: location.countryCode,
      lastRegion: location.region,
      lastCity: location.city,
      authenticationMethods,
    });

    if (result.outcome === 'account_ineligible') {
      throw new SessionError('session_account_ineligible');
    }
    if (result.outcome === 'family_unavailable') {
      throw new Error('Refresh-token family was not created for the session');
    }
    return result.session;
  }

  async authenticate(
    userId: number,
    sessionUuid: string,
    authVersion: number,
    metadata: SessionRequestMetadata,
    activityType: Exclude<LoginSessionActivityType, 'sign_in'> = 'access',
    expectedAuthenticationMethods?: readonly AuthenticationMethod[],
  ): Promise<AuthPrincipal | null> {
    const session = await this.repository.findForAuthentication(
      userId,
      sessionUuid,
    );
    const now = new Date();

    if (
      !session ||
      session.revokedAt ||
      session.expiresAt <= now ||
      session.refreshTokenFamily.revokedAt ||
      session.refreshTokenFamily.expiresAt <= now ||
      session.authVersion !== authVersion ||
      session.user.authVersion !== authVersion ||
      session.user.status !== 'active' ||
      session.user.mustChangePassword ||
      (expectedAuthenticationMethods !== undefined &&
        !authenticationMethodsMatch(
          session.authenticationMethods,
          expectedAuthenticationMethods,
        ))
    ) {
      return null;
    }

    const ipAddress = this.observedIp(metadata.ipAddress);
    const client = this.observedClient(metadata.userAgent);
    const ipChanged = ipAddress !== undefined && ipAddress !== session.lastIp;
    const clientChanged = client ? this.clientChanged(session, client) : false;
    const touchDue =
      session.lastSeenAt.getTime() <= now.getTime() - this.touchIntervalMs;

    if (activityType === 'refresh' || ipChanged || clientChanged || touchDue) {
      const active = await this.repository.recordRequestActivity({
        loginSessionId: session.loginSessionId,
        userId,
        refreshTokenFamilyId: session.refreshTokenFamilyId,
        activityType,
        occurredAt: now,
        touchBefore: new Date(now.getTime() - this.touchIntervalMs),
        ...(ipAddress === undefined ? {} : { ipAddress }),
        ...(ipChanged
          ? { location: await this.locationFor(ipAddress ?? null) }
          : {}),
        ...(client ? { client } : {}),
        markRefreshed: activityType === 'refresh',
      });
      if (!active) {
        return null;
      }
    }

    return {
      userId: session.user.userId,
      email: session.user.email,
      role: {
        roleId: session.user.role.roleId,
        code: session.user.role.code,
        name: session.user.role.name,
      },
      sessionUuid: session.sessionUuid,
      authenticationMethods: [...session.authenticationMethods],
      mfaEnrollmentRequired: isPasswordOnlyAuthentication(
        session.authenticationMethods,
      ),
    };
  }

  async list(
    userId: number,
    currentSessionUuid: string,
    manager?: EntityManager,
  ) {
    const rows = await (manager
      ? this.repository.findActiveForUser(userId, manager)
      : this.repository.findActiveForUser(userId));
    return rows.map((session) =>
      this.sessionResponse(session, currentSessionUuid),
    );
  }

  async listForAdministrator(
    userId: number,
    state: AdministratorSessionState,
    page: number,
    pageSize: number,
  ) {
    const [rows, total] = await this.repository.findPageForAdministrator(
      userId,
      state,
      page,
      pageSize,
    );
    return {
      items: rows.map((session) => ({
        ...this.sessionResponse(session, null),
        state:
          !session.revokedAt && session.expiresAt > new Date()
            ? ('active' as const)
            : ('ended' as const),
        revokedAt: session.revokedAt,
        revokeReason: session.revokeReason,
      })),
      page,
      pageSize,
      total,
      pages: Math.max(1, Math.ceil(total / pageSize)),
    };
  }

  private sessionResponse(
    session: LoginSessionEntity,
    currentSessionUuid: string | null,
  ) {
    return {
      id: session.sessionUuid,
      current:
        currentSessionUuid !== null &&
        session.sessionUuid === currentSessionUuid,
      signedInAt: session.createdAt,
      lastSeenAt: session.lastSeenAt,
      expiresAt: session.expiresAt,
      signIn: {
        ipAddress: session.signInIp,
        location: {
          countryCode: session.signInCountryCode,
          region: session.signInRegion,
          city: session.signInCity,
        },
      },
      ipAddress: session.lastIp,
      lastIpChangedAt: session.lastIpChangedAt,
      location: {
        countryCode: session.lastCountryCode,
        region: session.lastRegion,
        city: session.lastCity,
      },
      client: this.clientResponse(
        session.lastBrowserName,
        session.lastBrowserVersion,
        session.lastOsName,
        session.lastOsVersion,
        session.lastDeviceType,
      ),
      authenticationMethods: session.authenticationMethods,
    };
  }

  async activity(
    userId: number,
    sessionUuid: string,
    cursorValue: string | undefined,
    limit: number,
  ) {
    const cursor = cursorValue ? this.decodeCursor(cursorValue) : null;
    const rows = await this.repository.findOwnedActivity(
      userId,
      sessionUuid,
      cursor,
      limit + 1,
    );
    if (!rows) {
      throw new SessionError('session_not_found');
    }

    const hasMore = rows.length > limit;
    const page = hasMore ? rows.slice(0, limit) : rows;
    const last = page.at(-1);
    return {
      items: page.map((entry) => ({
        id: entry.loginSessionActivityId,
        occurredAt: entry.occurredAt,
        activityType: entry.activityType,
        ipAddress: entry.ipAddress,
        location: {
          countryCode: entry.countryCode,
          region: entry.region,
          city: entry.city,
        },
        client: this.clientResponse(
          entry.browserName,
          entry.browserVersion,
          entry.osName,
          entry.osVersion,
          entry.deviceType,
        ),
      })),
      nextCursor:
        hasMore && last
          ? this.encodeCursor({
              occurredAt: last.occurredAt,
              loginSessionActivityId: last.loginSessionActivityId,
            })
          : null,
    };
  }

  async revokeOwned(
    userId: number,
    sessionUuid: string,
    reason: SessionRevokeReason = 'user_sign_out',
  ): Promise<void> {
    const revoked = await this.repository.revokeOwned(
      userId,
      sessionUuid,
      new Date(),
      reason,
    );
    if (!revoked) {
      throw new SessionError('session_not_found');
    }
  }

  async revokeAll(userId: number, reason: SessionRevokeReason): Promise<void> {
    await this.repository.revokeAllForUser(userId, new Date(), reason);
  }

  async revokeIfOwned(
    userId: number,
    sessionUuid: string,
    reason: SessionRevokeReason = 'user_sign_out',
  ): Promise<void> {
    await this.repository.revokeOwned(userId, sessionUuid, new Date(), reason);
  }

  private observedIp(value: string | undefined): string | undefined {
    if (value === undefined) {
      return undefined;
    }
    return this.clientIp.normalize(value) ?? undefined;
  }

  private observedClient(
    value: string | undefined,
  ): SessionClientInfo | undefined {
    return value === undefined ? undefined : this.clientInfo.parse(value);
  }

  private clientChanged(
    session: LoginSessionEntity,
    client: SessionClientInfo,
  ): boolean {
    return (
      client.userAgent !== session.lastUserAgent ||
      client.browserName !== session.lastBrowserName ||
      client.browserVersion !== session.lastBrowserVersion ||
      client.osName !== session.lastOsName ||
      client.osVersion !== session.lastOsVersion ||
      client.deviceType !== session.lastDeviceType
    );
  }

  private async locationFor(ipAddress: string | null): Promise<IpLocation> {
    if (!ipAddress || !this.clientIp.isPublic(ipAddress)) {
      return UNKNOWN_IP_LOCATION;
    }
    try {
      return await this.geolocation.lookup(ipAddress);
    } catch {
      return UNKNOWN_IP_LOCATION;
    }
  }

  private clientResponse(
    browserName: string | null,
    browserVersion: string | null,
    osName: string | null,
    osVersion: string | null,
    deviceType: SessionClientInfo['deviceType'] | null,
  ) {
    return {
      browser: [browserName, browserVersion].filter(Boolean).join(' ') || null,
      os: [osName, osVersion].filter(Boolean).join(' ') || null,
      deviceType: deviceType ?? 'unknown',
    };
  }

  private encodeCursor(cursor: SessionActivityCursor): string {
    return Buffer.from(
      JSON.stringify({
        at: cursor.occurredAt.toISOString(),
        id: cursor.loginSessionActivityId,
      } satisfies EncodedActivityCursor),
    ).toString('base64url');
  }

  private decodeCursor(value: string): SessionActivityCursor {
    try {
      const parsed = JSON.parse(
        Buffer.from(value, 'base64url').toString('utf8'),
      ) as Partial<EncodedActivityCursor>;
      const occurredAt = new Date(parsed.at ?? '');
      if (
        !Number.isSafeInteger(parsed.id) ||
        Number(parsed.id) < 1 ||
        Number.isNaN(occurredAt.getTime())
      ) {
        throw new Error('invalid cursor');
      }
      return {
        occurredAt,
        loginSessionActivityId: Number(parsed.id),
      };
    } catch {
      throw new SessionError('session_activity_cursor_invalid');
    }
  }
}
