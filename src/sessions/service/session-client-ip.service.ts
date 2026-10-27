import { Injectable } from '@nestjs/common';
import { BlockList, isIP } from 'node:net';

const NON_PUBLIC_ADDRESSES = new BlockList();
NON_PUBLIC_ADDRESSES.addSubnet('0.0.0.0', 8, 'ipv4');
NON_PUBLIC_ADDRESSES.addSubnet('10.0.0.0', 8, 'ipv4');
NON_PUBLIC_ADDRESSES.addSubnet('100.64.0.0', 10, 'ipv4');
NON_PUBLIC_ADDRESSES.addSubnet('127.0.0.0', 8, 'ipv4');
NON_PUBLIC_ADDRESSES.addSubnet('169.254.0.0', 16, 'ipv4');
NON_PUBLIC_ADDRESSES.addSubnet('172.16.0.0', 12, 'ipv4');
NON_PUBLIC_ADDRESSES.addSubnet('192.0.0.0', 24, 'ipv4');
NON_PUBLIC_ADDRESSES.addSubnet('192.0.2.0', 24, 'ipv4');
NON_PUBLIC_ADDRESSES.addSubnet('192.168.0.0', 16, 'ipv4');
NON_PUBLIC_ADDRESSES.addSubnet('198.18.0.0', 15, 'ipv4');
NON_PUBLIC_ADDRESSES.addSubnet('198.51.100.0', 24, 'ipv4');
NON_PUBLIC_ADDRESSES.addSubnet('203.0.113.0', 24, 'ipv4');
NON_PUBLIC_ADDRESSES.addSubnet('224.0.0.0', 4, 'ipv4');
NON_PUBLIC_ADDRESSES.addSubnet('240.0.0.0', 4, 'ipv4');
NON_PUBLIC_ADDRESSES.addAddress('::', 'ipv6');
NON_PUBLIC_ADDRESSES.addAddress('::1', 'ipv6');
NON_PUBLIC_ADDRESSES.addSubnet('fc00::', 7, 'ipv6');
NON_PUBLIC_ADDRESSES.addSubnet('fe80::', 10, 'ipv6');
NON_PUBLIC_ADDRESSES.addSubnet('2001:db8::', 32, 'ipv6');
NON_PUBLIC_ADDRESSES.addSubnet('ff00::', 8, 'ipv6');

@Injectable()
export class SessionClientIpService {
  normalize(value: string | undefined): string | null {
    if (!value) {
      return null;
    }

    const withoutZone = value.split('%', 1)[0];
    const normalized = withoutZone.startsWith('::ffff:')
      ? withoutZone.slice(7)
      : withoutZone;

    return isIP(normalized) === 0 ? null : normalized;
  }

  isPublic(value: string): boolean {
    const family = isIP(value);
    return (
      family !== 0 &&
      !NON_PUBLIC_ADDRESSES.check(value, family === 4 ? 'ipv4' : 'ipv6')
    );
  }
}
