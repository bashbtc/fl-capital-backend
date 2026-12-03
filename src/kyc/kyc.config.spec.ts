import { parseKycConfig } from './kyc.config.js';

describe('parseKycConfig', () => {
  const enabled = {
    BEORG_ENABLED: 'true',
    BEORG_TOKEN: 'test-token',
    BEORG_MACHINE_UID: 'test-machine',
    BEORG_PROJECT_ID: 'test-project',
  };
  it('disables paid provider calls by default and freezes configuration', () => {
    expect(parseKycConfig({})).toMatchObject({
      enabled: false,
      token: null,
      pollIntervalSeconds: 15,
    });
    expect(Object.isFrozen(parseKycConfig({}))).toBe(true);
  });
  it('requires credentials only when enabled', () => {
    expect(parseKycConfig(enabled).enabled).toBe(true);
    for (const key of [
      'BEORG_TOKEN',
      'BEORG_MACHINE_UID',
      'BEORG_PROJECT_ID',
    ]) {
      expect(() => parseKycConfig({ ...enabled, [key]: '' })).toThrow(key);
    }
  });
  it.each(['secret value', 'secret\nvalue', 'а', 'x'.repeat(257)])(
    'rejects unsafe credentials without echoing them',
    (value) => {
      expect(() => parseKycConfig({ ...enabled, BEORG_TOKEN: value })).toThrow(
        'BEORG_TOKEN',
      );
    },
  );
  it.each([
    ['BEORG_REQUEST_TIMEOUT_MS', '999'],
    ['BEORG_POLL_INTERVAL_SECONDS', '121'],
    ['BEORG_PROCESSING_TIMEOUT_SECONDS', '119'],
    ['BEORG_ENABLED', 'yes'],
  ])('rejects invalid %s', (key, value) => {
    expect(() => parseKycConfig({ ...enabled, [key]: value })).toThrow(key);
  });
});
