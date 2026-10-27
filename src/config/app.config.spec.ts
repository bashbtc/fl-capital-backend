import { parseAppConfig } from './app.config.js';

describe('parseAppConfig', () => {
  it('normalizes defaults, exact origins, and proxy forms', () => {
    expect(parseAppConfig({})).toEqual({
      nodeEnvironment: 'development',
      port: 3000,
      logLevel: 'info',
      apiDocsEnabled: false,
      frontendOrigins: ['http://localhost:5173'],
      trustProxy: false,
      defaultRateLimitPerMinute: 120,
    });
    expect(parseAppConfig({ TRUST_PROXY: '2' }).trustProxy).toBe(2);
    expect(
      parseAppConfig({ TRUST_PROXY: 'loopback, 10.0.0.0/8' }).trustProxy,
    ).toBe('loopback, 10.0.0.0/8');
  });

  it.each([
    ['LOG_LEVEL', 'verbose'],
    ['PORT', '3000.5'],
    ['API_DOCS_ENABLED', 'yes'],
    ['TRUST_PROXY', 'not a proxy expression'],
    ['FRONTEND_ORIGINS', 'http://localhost:5173/'],
  ])('rejects malformed %s', (key, value) => {
    expect(() => parseAppConfig({ [key]: value })).toThrow(key);
  });
});
