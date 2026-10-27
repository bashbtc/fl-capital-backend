import { parseGeoipConfig } from './geoip.config.js';

describe('parseGeoipConfig', () => {
  it('maps an empty path to disabled and accepts absolute paths', () => {
    expect(parseGeoipConfig({})).toEqual({ databasePath: null });
    expect(parseGeoipConfig({ GEOIP_DATABASE_PATH: '' })).toEqual({
      databasePath: null,
    });
    expect(
      parseGeoipConfig({ GEOIP_DATABASE_PATH: '/data/city.mmdb' }),
    ).toEqual({ databasePath: '/data/city.mmdb' });
  });

  it('rejects relative paths', () => {
    expect(() =>
      parseGeoipConfig({ GEOIP_DATABASE_PATH: './city.mmdb' }),
    ).toThrow('absolute path');
  });
});
