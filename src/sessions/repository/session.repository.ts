import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  DataSource,
  In,
  IsNull,
  type EntityManager,
  Repository,
} from 'typeorm';
import type { AuthenticationMethod } from '../../auth/authentication-method.js';
import { RefreshTokenFamilyEntity } from '../../auth/entity/refresh-token-family.entity.js';
import type { IpLocation } from '../../geoip/provider/ip-geolocation.provider.js';
import { UserEntity } from '../../users/entity/user.entity.js';
import { LoginSessionActivityEntity } from '../entity/login-session-activity.entity.js';
import { LoginSessionEntity } from '../entity/login-session.entity.js';
import type { LoginSessionActivityType } from '../login-session-activity-type.js';
import type { SessionRevokeReason } from '../session-revoke-reason.js';
import type { SessionClientInfo } from '../service/session-client-info.service.js';

export interface OpenSessionInput {
  sessionUuid: string;
  userId: number;
  authVersion: number;
  createdAt: Date;
  lastSeenAt: Date;
  signInIp: string | null;
  signInCountryCode: string | null;
  signInRegion: string | null;
  signInCity: string | null;
  lastIp: string | null;
  lastUserAgent: string | null;
  lastBrowserName: string | null;
  lastBrowserVersion: string | null;
  lastOsName: string | null;
  lastOsVersion: string | null;
  lastDeviceType: SessionClientInfo['deviceType'];
  lastCountryCode: string | null;
  lastRegion: string | null;
  lastCity: string | null;
  authenticationMethods: AuthenticationMethod[];
}

export interface RecordRequestActivityInput {
  loginSessionId: number;
  userId: number;
  refreshTokenFamilyId: number;
  activityType: Exclude<LoginSessionActivityType, 'sign_in'>;
  occurredAt: Date;
  touchBefore: Date;
  ipAddress?: string;
  location?: IpLocation;
  client?: SessionClientInfo;
  markRefreshed: boolean;
}

export interface SessionActivityCursor {
  occurredAt: Date;
  loginSessionActivityId: number;
}

export type AdministratorSessionState = 'all' | 'active' | 'ended';

export type OpenSessionResult =
  | { outcome: 'opened'; session: LoginSessionEntity }
  | { outcome: 'family_unavailable' }
  | { outcome: 'account_ineligible' };

@Injectable()
export class SessionRepository {
  constructor(
    private readonly dataSource: DataSource,
    @InjectRepository(LoginSessionEntity)
    private readonly loginSessionRepository: Repository<LoginSessionEntity>,
  ) {}

  openForEligibleAccount(input: OpenSessionInput): Promise<OpenSessionResult> {
    return this.dataSource.transaction(async (manager) => {
      const user = await manager.getRepository(UserEntity).findOne({
        where: { userId: input.userId },
        lock: { mode: 'pessimistic_write' },
      });

      if (
        !user ||
        user.status !== 'active' ||
        user.mustChangePassword ||
        user.authVersion !== input.authVersion
      ) {
        return { outcome: 'account_ineligible' };
      }

      const family = await manager
        .getRepository(RefreshTokenFamilyEntity)
        .findOne({
          where: {
            sessionUuid: input.sessionUuid,
            userId: input.userId,
            revokedAt: IsNull(),
          },
          lock: { mode: 'pessimistic_read' },
        });

      if (!family || family.expiresAt <= input.createdAt) {
        return { outcome: 'family_unavailable' };
      }

      const sessionRepository = manager.getRepository(LoginSessionEntity);
      const session = await sessionRepository.save(
        sessionRepository.create({
          ...input,
          refreshTokenFamilyId: family.refreshTokenFamilyId,
          lastIpChangedAt: null,
          lastRefreshedAt: null,
          expiresAt: family.expiresAt,
          revokedAt: null,
          revokeReason: null,
        }),
      );
      await manager.getRepository(LoginSessionActivityEntity).insert({
        loginSessionId: session.loginSessionId,
        occurredAt: input.createdAt,
        activityType: 'sign_in',
        ipAddress: input.lastIp,
        countryCode: input.lastCountryCode,
        region: input.lastRegion,
        city: input.lastCity,
        userAgent: input.lastUserAgent,
        browserName: input.lastBrowserName,
        browserVersion: input.lastBrowserVersion,
        osName: input.lastOsName,
        osVersion: input.lastOsVersion,
        deviceType: input.lastDeviceType,
      });
      await manager
        .getRepository(UserEntity)
        .update(
          { userId: input.userId, deletedAt: IsNull() },
          { lastSignedInAt: input.createdAt },
        );
      return { outcome: 'opened', session };
    });
  }

  findForAuthentication(
    userId: number,
    sessionUuid: string,
  ): Promise<LoginSessionEntity | null> {
    return this.loginSessionRepository
      .createQueryBuilder('session')
      .innerJoinAndSelect('session.user', 'user')
      .innerJoinAndSelect('user.role', 'role')
      .innerJoinAndSelect('session.refreshTokenFamily', 'family')
      .where('session.session_uuid = :sessionUuid', { sessionUuid })
      .andWhere('session.user_id = :userId', { userId })
      .getOne();
  }

  recordRequestActivity(input: RecordRequestActivityInput): Promise<boolean> {
    return this.dataSource.transaction(async (manager) => {
      const user = await manager.getRepository(UserEntity).findOne({
        where: { userId: input.userId },
        select: { userId: true },
        lock: { mode: 'pessimistic_write' },
      });
      if (!user) {
        return false;
      }

      const family = await manager
        .getRepository(RefreshTokenFamilyEntity)
        .findOne({
          where: {
            refreshTokenFamilyId: input.refreshTokenFamilyId,
            userId: input.userId,
          },
          select: { refreshTokenFamilyId: true },
          lock: { mode: 'pessimistic_write' },
        });
      if (!family) {
        return false;
      }

      const sessionRepository = manager.getRepository(LoginSessionEntity);
      const session = await sessionRepository.findOne({
        where: {
          loginSessionId: input.loginSessionId,
          userId: input.userId,
          refreshTokenFamilyId: input.refreshTokenFamilyId,
          revokedAt: IsNull(),
        },
        lock: { mode: 'pessimistic_write' },
      });
      if (!session) {
        return false;
      }

      const ipChanged =
        input.ipAddress !== undefined && input.ipAddress !== session.lastIp;
      const clientChanged =
        input.client !== undefined &&
        (input.client.userAgent !== session.lastUserAgent ||
          input.client.browserName !== session.lastBrowserName ||
          input.client.browserVersion !== session.lastBrowserVersion ||
          input.client.osName !== session.lastOsName ||
          input.client.osVersion !== session.lastOsVersion ||
          input.client.deviceType !== session.lastDeviceType);
      const metadataChanged = ipChanged || clientChanged;
      const shouldTouch =
        metadataChanged ||
        input.markRefreshed ||
        session.lastSeenAt <= input.touchBefore;

      if (!shouldTouch) {
        return true;
      }

      const lastIp = ipChanged ? input.ipAddress! : session.lastIp;
      const location = ipChanged
        ? (input.location ?? { countryCode: null, region: null, city: null })
        : {
            countryCode: session.lastCountryCode,
            region: session.lastRegion,
            city: session.lastCity,
          };
      const client = input.client ?? {
        userAgent: session.lastUserAgent,
        browserName: session.lastBrowserName,
        browserVersion: session.lastBrowserVersion,
        osName: session.lastOsName,
        osVersion: session.lastOsVersion,
        deviceType: session.lastDeviceType ?? 'unknown',
      };

      await sessionRepository.update(
        { loginSessionId: session.loginSessionId, deletedAt: IsNull() },
        {
          lastSeenAt: input.occurredAt,
          ...(input.markRefreshed ? { lastRefreshedAt: input.occurredAt } : {}),
          ...(ipChanged
            ? {
                lastIp,
                lastIpChangedAt: input.occurredAt,
                lastCountryCode: location.countryCode,
                lastRegion: location.region,
                lastCity: location.city,
              }
            : {}),
          ...(clientChanged
            ? {
                lastUserAgent: client.userAgent,
                lastBrowserName: client.browserName,
                lastBrowserVersion: client.browserVersion,
                lastOsName: client.osName,
                lastOsVersion: client.osVersion,
                lastDeviceType: client.deviceType,
              }
            : {}),
        },
      );

      if (metadataChanged) {
        await manager.getRepository(LoginSessionActivityEntity).insert({
          loginSessionId: session.loginSessionId,
          occurredAt: input.occurredAt,
          activityType: input.activityType,
          ipAddress: lastIp,
          countryCode: location.countryCode,
          region: location.region,
          city: location.city,
          userAgent: client.userAgent,
          browserName: client.browserName,
          browserVersion: client.browserVersion,
          osName: client.osName,
          osVersion: client.osVersion,
          deviceType: client.deviceType,
        });
      }

      return true;
    });
  }

  findActiveForUser(
    userId: number,
    manager?: EntityManager,
  ): Promise<LoginSessionEntity[]> {
    return (
      manager
        ? manager.getRepository(LoginSessionEntity)
        : this.loginSessionRepository
    )
      .createQueryBuilder('session')
      .where('session.user_id = :userId', { userId })
      .andWhere('session.revoked_at IS NULL')
      .andWhere('session.expires_at > now()')
      .orderBy('session.last_seen_at', 'DESC')
      .getMany();
  }

  findPageForAdministrator(
    userId: number,
    state: AdministratorSessionState,
    page: number,
    pageSize: number,
  ): Promise<[LoginSessionEntity[], number]> {
    const query = this.loginSessionRepository
      .createQueryBuilder('session')
      .where('session.user_id = :userId', { userId })
      .andWhere('session.deleted_at IS NULL');
    if (state === 'active') {
      query
        .andWhere('session.revoked_at IS NULL')
        .andWhere('session.expires_at > now()');
    } else if (state === 'ended') {
      query.andWhere(
        '(session.revoked_at IS NOT NULL OR session.expires_at <= now())',
      );
    }
    return query
      .orderBy('session.last_seen_at', 'DESC')
      .addOrderBy('session.login_session_id', 'DESC')
      .skip((page - 1) * pageSize)
      .take(pageSize)
      .getManyAndCount();
  }

  async findOwnedActivity(
    userId: number,
    sessionUuid: string,
    cursor: SessionActivityCursor | null,
    limit: number,
  ): Promise<LoginSessionActivityEntity[] | null> {
    const session = await this.loginSessionRepository.findOne({
      where: { userId, sessionUuid },
      select: { loginSessionId: true },
    });
    if (!session) {
      return null;
    }

    const query = this.dataSource
      .getRepository(LoginSessionActivityEntity)
      .createQueryBuilder('activity')
      .where('activity.login_session_id = :loginSessionId', {
        loginSessionId: session.loginSessionId,
      });
    if (cursor) {
      query.andWhere(
        '(activity.occurred_at < :occurredAt OR (activity.occurred_at = :occurredAt AND activity.login_session_activity_id < :activityId))',
        {
          occurredAt: cursor.occurredAt,
          activityId: cursor.loginSessionActivityId,
        },
      );
    }

    return query
      .orderBy('activity.occurred_at', 'DESC')
      .addOrderBy('activity.login_session_activity_id', 'DESC')
      .take(limit)
      .getMany();
  }

  revokeOwned(
    userId: number,
    sessionUuid: string,
    revokedAt: Date,
    reason: SessionRevokeReason,
  ): Promise<boolean> {
    return this.dataSource.transaction((manager) =>
      this.revokeOwnedInTransaction(
        manager,
        userId,
        sessionUuid,
        revokedAt,
        reason,
      ),
    );
  }

  revokeAllForUser(
    userId: number,
    revokedAt: Date,
    reason: SessionRevokeReason,
  ): Promise<boolean> {
    return this.dataSource.transaction((manager) =>
      this.revokeAllForUserInTransaction(manager, userId, revokedAt, reason),
    );
  }

  revokeAllForLockedUser(
    manager: EntityManager,
    userId: number,
    revokedAt: Date,
    reason: SessionRevokeReason,
  ): Promise<boolean> {
    return this.revokeAllForLockedUserInTransaction(
      manager,
      userId,
      revokedAt,
      reason,
    );
  }

  revokeForLockedUser(
    manager: EntityManager,
    userId: number,
    sessionUuid: string,
    revokedAt: Date,
    reason: SessionRevokeReason,
  ): Promise<boolean> {
    return this.revokeOwnedInTransaction(
      manager,
      userId,
      sessionUuid,
      revokedAt,
      reason,
    );
  }

  revokeFamily(
    familyKey: string,
    revokedAt: Date,
    reason: SessionRevokeReason,
  ): Promise<boolean> {
    return this.dataSource.transaction((manager) =>
      this.revokeFamilyInTransaction(manager, familyKey, revokedAt, reason),
    );
  }

  private async revokeOwnedInTransaction(
    manager: EntityManager,
    userId: number,
    sessionUuid: string,
    revokedAt: Date,
    reason: SessionRevokeReason,
  ): Promise<boolean> {
    if (!(await this.lockUser(manager, userId))) {
      return false;
    }
    const sessionRepository = manager.getRepository(LoginSessionEntity);
    const reference = await sessionRepository.findOne({
      where: { userId, sessionUuid, revokedAt: IsNull() },
      select: { loginSessionId: true, refreshTokenFamilyId: true },
    });
    if (!reference) {
      return false;
    }
    await this.lockFamilies(manager, [reference.refreshTokenFamilyId]);
    await this.revokeFamilies(
      manager,
      [reference.refreshTokenFamilyId],
      revokedAt,
      reason,
    );
    const result = await sessionRepository.update(
      {
        loginSessionId: reference.loginSessionId,
        revokedAt: IsNull(),
        deletedAt: IsNull(),
      },
      { revokedAt, revokeReason: reason },
    );
    return result.affected === 1;
  }

  private async revokeAllForUserInTransaction(
    manager: EntityManager,
    userId: number,
    revokedAt: Date,
    reason: SessionRevokeReason,
  ): Promise<boolean> {
    if (!(await this.lockUser(manager, userId))) {
      return false;
    }
    return this.revokeAllForLockedUserInTransaction(
      manager,
      userId,
      revokedAt,
      reason,
    );
  }

  private async revokeAllForLockedUserInTransaction(
    manager: EntityManager,
    userId: number,
    revokedAt: Date,
    reason: SessionRevokeReason,
  ): Promise<boolean> {
    const families = await manager
      .getRepository(RefreshTokenFamilyEntity)
      .createQueryBuilder('family')
      .select('family.refreshTokenFamilyId')
      .where('family.user_id = :userId', { userId })
      .orderBy('family.refresh_token_family_id', 'ASC')
      .setLock('pessimistic_write')
      .getMany();
    const familyIds = families.map((family) => family.refreshTokenFamilyId);
    if (familyIds.length === 0) {
      return false;
    }
    await this.revokeFamilies(manager, familyIds, revokedAt, reason);
    await manager.getRepository(LoginSessionEntity).update(
      {
        refreshTokenFamilyId: In(familyIds),
        revokedAt: IsNull(),
        deletedAt: IsNull(),
      },
      { revokedAt, revokeReason: reason },
    );
    return true;
  }

  private async revokeFamilyInTransaction(
    manager: EntityManager,
    familyKey: string,
    revokedAt: Date,
    reason: SessionRevokeReason,
  ): Promise<boolean> {
    const familyRepository = manager.getRepository(RefreshTokenFamilyEntity);
    const reference = await familyRepository.findOne({
      where: { familyKey },
      select: { userId: true },
    });
    if (!reference || !(await this.lockUser(manager, reference.userId))) {
      return false;
    }
    const family = await familyRepository.findOne({
      where: { familyKey },
      lock: { mode: 'pessimistic_write' },
    });
    if (!family) {
      return false;
    }
    const effectiveReason =
      family.revokedAt && family.revokeReason ? family.revokeReason : reason;
    await this.revokeFamilies(
      manager,
      [family.refreshTokenFamilyId],
      revokedAt,
      effectiveReason,
    );
    await manager.getRepository(LoginSessionEntity).update(
      {
        refreshTokenFamilyId: family.refreshTokenFamilyId,
        revokedAt: IsNull(),
        deletedAt: IsNull(),
      },
      { revokedAt, revokeReason: effectiveReason },
    );
    return true;
  }

  private async lockUser(
    manager: EntityManager,
    userId: number,
  ): Promise<boolean> {
    const user = await manager.getRepository(UserEntity).findOne({
      where: { userId },
      select: { userId: true },
      lock: { mode: 'pessimistic_write' },
    });
    return user !== null;
  }

  private async lockFamilies(
    manager: EntityManager,
    familyIds: number[],
  ): Promise<void> {
    await manager
      .getRepository(RefreshTokenFamilyEntity)
      .createQueryBuilder('family')
      .select('family.refreshTokenFamilyId')
      .where('family.refresh_token_family_id IN (:...familyIds)', { familyIds })
      .orderBy('family.refresh_token_family_id', 'ASC')
      .setLock('pessimistic_write')
      .getMany();
  }

  private async revokeFamilies(
    manager: EntityManager,
    familyIds: number[],
    revokedAt: Date,
    reason: SessionRevokeReason,
  ): Promise<void> {
    await manager.getRepository(RefreshTokenFamilyEntity).update(
      {
        refreshTokenFamilyId: In(familyIds),
        revokedAt: IsNull(),
        deletedAt: IsNull(),
      },
      { revokedAt, revokeReason: reason },
    );
  }
}
