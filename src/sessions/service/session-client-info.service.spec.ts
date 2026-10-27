import { SessionClientInfoService } from './session-client-info.service.js';

describe('SessionClientInfoService', () => {
  const service = new SessionClientInfoService();

  it('parses bounded display-only browser metadata', () => {
    const result = service.parse(
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 ' +
        '(KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36',
    );

    expect(result.browserName).toBe('Chrome');
    expect(result.osName).toBe('macOS');
    expect(result.deviceType).toBe('desktop');
  });

  it('caps the retained raw user-agent length', () => {
    expect(service.parse('x'.repeat(2_000)).userAgent).toHaveLength(1_024);
  });

  it('returns unknown metadata for a missing user agent', () => {
    expect(service.parse(undefined)).toEqual({
      userAgent: null,
      browserName: null,
      browserVersion: null,
      osName: null,
      osVersion: null,
      deviceType: 'unknown',
    });
  });
});
