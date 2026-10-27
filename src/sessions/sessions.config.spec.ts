import { parseSessionsConfig } from './sessions.config.js';

describe('parseSessionsConfig', () => {
  it('normalizes bounded session intervals', () => {
    expect(parseSessionsConfig({})).toEqual({
      touchIntervalSeconds: 300,
      retentionDays: 90,
      cleanupIntervalSeconds: 86_400,
    });
    expect(() =>
      parseSessionsConfig({ AUTH_SESSION_RETENTION_DAYS: '0' }),
    ).toThrow('AUTH_SESSION_RETENTION_DAYS');
  });
});
