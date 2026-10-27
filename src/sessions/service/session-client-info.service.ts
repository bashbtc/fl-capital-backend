import { Injectable } from '@nestjs/common';
import Bowser from 'bowser';
import type { SessionDeviceType } from '../session-device-type.js';

export interface SessionClientInfo {
  userAgent: string | null;
  browserName: string | null;
  browserVersion: string | null;
  osName: string | null;
  osVersion: string | null;
  deviceType: SessionDeviceType;
}

function bounded(value: string | undefined, maximum: number): string | null {
  return value ? value.slice(0, maximum) : null;
}

@Injectable()
export class SessionClientInfoService {
  parse(userAgent: string | undefined): SessionClientInfo {
    const boundedUserAgent = bounded(userAgent, 1_024);

    if (!boundedUserAgent) {
      return {
        userAgent: null,
        browserName: null,
        browserVersion: null,
        osName: null,
        osVersion: null,
        deviceType: 'unknown',
      };
    }

    const parsed = Bowser.parse(boundedUserAgent);
    const rawDeviceType = parsed.platform.type;
    const deviceType =
      rawDeviceType === 'mobile' || rawDeviceType === 'tablet'
        ? rawDeviceType
        : rawDeviceType === undefined || rawDeviceType === 'desktop'
          ? 'desktop'
          : 'unknown';

    return {
      userAgent: boundedUserAgent,
      browserName: bounded(parsed.browser.name, 100),
      browserVersion: bounded(parsed.browser.version, 50),
      osName: bounded(parsed.os.name, 100),
      osVersion: bounded(parsed.os.version, 50),
      deviceType,
    };
  }
}
