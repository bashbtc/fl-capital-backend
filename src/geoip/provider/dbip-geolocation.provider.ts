import { Inject, Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { isIP } from 'node:net';
import { open, type CityResponse, type Reader } from 'maxmind';
import { geoipConfig, type RegisteredGeoipConfig } from '../geoip.config.js';
import {
  IpGeolocationProvider,
  type IpLocation,
  UNKNOWN_IP_LOCATION,
} from './ip-geolocation.provider.js';

@Injectable()
export class DbipGeolocationProvider
  extends IpGeolocationProvider
  implements OnModuleInit
{
  private readonly logger = new Logger(DbipGeolocationProvider.name);
  private reader: Reader<CityResponse> | null = null;
  private initialized = false;
  private runtimeFailureLoggedAt = 0;

  constructor(
    @Inject(geoipConfig.KEY) private readonly config: RegisteredGeoipConfig,
  ) {
    super();
  }

  async onModuleInit(): Promise<void> {
    if (this.initialized) {
      return;
    }
    this.initialized = true;

    const databasePath = this.config.databasePath;

    if (databasePath === null) {
      this.logger.log('GeoIP is disabled');
      return;
    }

    this.reader = await this.tryOpen(databasePath);
    if (this.reader) {
      this.logger.log('GeoIP is enabled');
      return;
    }

    this.reader = await this.tryOpen(`${databasePath}.previous`);
    if (this.reader) {
      this.logger.warn('GeoIP is using the previous database');
      return;
    }

    this.logger.warn(
      'GeoIP is unavailable; session locations will remain unknown',
    );
  }

  async lookup(ipAddress: string): Promise<IpLocation> {
    if (isIP(ipAddress) === 0 || !this.reader) {
      return UNKNOWN_IP_LOCATION;
    }

    try {
      const result = this.reader.get(ipAddress);
      if (!result) {
        return UNKNOWN_IP_LOCATION;
      }

      return {
        countryCode: result.country?.iso_code?.toUpperCase() ?? null,
        region: result.subdivisions?.[0]?.names.en ?? null,
        city: result.city?.names.en ?? null,
      };
    } catch {
      this.reader = null;
      this.logRuntimeFailure();
      return UNKNOWN_IP_LOCATION;
    }
  }

  private async tryOpen(
    databasePath: string,
  ): Promise<Reader<CityResponse> | null> {
    try {
      const reader = await open<CityResponse>(databasePath);
      return /city/i.test(reader.metadata.databaseType) ? reader : null;
    } catch {
      return null;
    }
  }

  private logRuntimeFailure(): void {
    const now = Date.now();
    if (now - this.runtimeFailureLoggedAt < 60_000) {
      return;
    }

    this.runtimeFailureLoggedAt = now;
    this.logger.warn(
      'GeoIP reader failed and was disabled; session locations will remain unknown',
    );
  }
}
