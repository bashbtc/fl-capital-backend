const { openMock } = vi.hoisted(() => ({ openMock: vi.fn() }));

vi.mock('maxmind', () => ({ open: openMock }));

import { DbipGeolocationProvider } from './dbip-geolocation.provider.js';
import { UNKNOWN_IP_LOCATION } from './ip-geolocation.provider.js';

describe('DbipGeolocationProvider', () => {
  beforeEach(() => {
    openMock.mockReset();
  });

  it('stays disabled when no database path is configured', async () => {
    const provider = createProvider(null);

    await expect(provider.onModuleInit()).resolves.toBeUndefined();
    await expect(provider.lookup('8.8.8.8')).resolves.toBe(UNKNOWN_IP_LOCATION);
    expect(openMock).not.toHaveBeenCalled();
  });

  it('opens once without a watcher and reuses the reader', async () => {
    const get = vi.fn().mockReturnValue({
      country: { iso_code: 'us' },
      subdivisions: [{ names: { en: 'California' } }],
      city: { names: { en: 'Mountain View' } },
    });
    openMock.mockResolvedValue({
      get,
      metadata: { databaseType: 'DBIP-City-Lite' },
    });
    const provider = createProvider('/data/city.mmdb');

    await provider.onModuleInit();
    await provider.onModuleInit();
    await expect(provider.lookup('8.8.8.8')).resolves.toEqual({
      countryCode: 'US',
      region: 'California',
      city: 'Mountain View',
    });
    await provider.lookup('1.1.1.1');

    expect(openMock).toHaveBeenCalledOnce();
    expect(openMock).toHaveBeenCalledWith('/data/city.mmdb');
    expect(get).toHaveBeenCalledTimes(2);
  });

  it('falls back to the previous database', async () => {
    const get = vi.fn().mockReturnValue(null);
    openMock.mockRejectedValueOnce(new Error('invalid')).mockResolvedValue({
      get,
      metadata: { databaseType: 'DBIP-City-Lite' },
    });
    const provider = createProvider('/data/city.mmdb');

    await expect(provider.onModuleInit()).resolves.toBeUndefined();
    expect(openMock).toHaveBeenNthCalledWith(1, '/data/city.mmdb');
    expect(openMock).toHaveBeenNthCalledWith(2, '/data/city.mmdb.previous');
    await expect(provider.lookup('8.8.8.8')).resolves.toBe(UNKNOWN_IP_LOCATION);
  });

  it('degrades to unknown when both files are invalid', async () => {
    openMock.mockRejectedValue(new Error('invalid'));
    const provider = createProvider('/data/city.mmdb');

    await expect(provider.onModuleInit()).resolves.toBeUndefined();
    await expect(provider.lookup('8.8.8.8')).resolves.toBe(UNKNOWN_IP_LOCATION);
  });

  it('does not call the reader for malformed addresses or ordinary misses', async () => {
    const get = vi.fn().mockReturnValue(null);
    openMock.mockResolvedValue({
      get,
      metadata: { databaseType: 'DBIP-City-Lite' },
    });
    const provider = createProvider('/data/city.mmdb');
    await provider.onModuleInit();

    await expect(provider.lookup('not-an-ip')).resolves.toBe(
      UNKNOWN_IP_LOCATION,
    );
    expect(get).not.toHaveBeenCalled();
    await expect(provider.lookup('203.0.113.1')).resolves.toBe(
      UNKNOWN_IP_LOCATION,
    );
  });

  it('maps partial records and normalizes country codes', async () => {
    openMock.mockResolvedValue({
      get: vi.fn().mockReturnValue({ country: { iso_code: 'gb' } }),
      metadata: { databaseType: 'DBIP-City-Lite' },
    });
    const provider = createProvider('/data/city.mmdb');
    await provider.onModuleInit();

    await expect(provider.lookup('1.1.1.1')).resolves.toEqual({
      countryCode: 'GB',
      region: null,
      city: null,
    });
  });

  it('disables a reader that throws during lookup', async () => {
    const get = vi.fn().mockImplementation(() => {
      throw new Error('reader failure');
    });
    openMock.mockResolvedValue({
      get,
      metadata: { databaseType: 'DBIP-City-Lite' },
    });
    const provider = createProvider('/data/city.mmdb');
    await provider.onModuleInit();

    await expect(provider.lookup('8.8.8.8')).resolves.toBe(UNKNOWN_IP_LOCATION);
    await expect(provider.lookup('1.1.1.1')).resolves.toBe(UNKNOWN_IP_LOCATION);
    expect(get).toHaveBeenCalledOnce();
  });
});

function createProvider(databasePath: string | null): DbipGeolocationProvider {
  return new DbipGeolocationProvider({ databasePath });
}
