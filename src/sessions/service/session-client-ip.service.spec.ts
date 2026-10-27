import { SessionClientIpService } from './session-client-ip.service.js';

describe('SessionClientIpService', () => {
  const service = new SessionClientIpService();

  it('normalizes IPv4-mapped IPv6 addresses', () => {
    expect(service.normalize('::ffff:203.0.113.8')).toBe('203.0.113.8');
  });

  it('distinguishes public addresses from local and documentation ranges', () => {
    expect(service.isPublic('8.8.8.8')).toBe(true);
    expect(service.isPublic('127.0.0.1')).toBe(false);
    expect(service.isPublic('10.0.0.1')).toBe(false);
    expect(service.isPublic('203.0.113.8')).toBe(false);
    expect(service.isPublic('2001:db8::1')).toBe(false);
  });

  it('rejects malformed addresses', () => {
    expect(service.normalize(undefined)).toBeNull();
    expect(service.normalize('not-an-address')).toBeNull();
  });
});
