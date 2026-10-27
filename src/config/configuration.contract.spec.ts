import { Test, type TestingModule } from '@nestjs/testing';
import { ConfigModule } from '@nestjs/config';
import { authConfig, parseAuthConfig } from '../auth/auth.config.js';
import {
  databaseConfig,
  parseDatabaseConfig,
} from '../database/database.config.js';
import { geoipConfig, parseGeoipConfig } from '../geoip/geoip.config.js';
import {
  parseSessionsConfig,
  sessionsConfig,
} from '../sessions/sessions.config.js';
import { appConfig, parseAppConfig } from './app.config.js';
import { APPLICATION_ENVIRONMENT_KEYS } from './configuration.keys.js';
import { validateEnvironment } from './environment.js';

describe('Nest configuration contract', () => {
  const original = new Map<string, string | undefined>();
  let module: TestingModule | undefined;

  beforeEach(() => {
    for (const key of APPLICATION_ENVIRONMENT_KEYS) {
      original.set(key, process.env[key]);
      delete process.env[key];
    }
    process.env.DATABASE_URL =
      'postgresql://test:test@127.0.0.1:15432/configuration';
    process.env.NODE_ENV = 'test';
    process.env.PORT = '4100';
    process.env.TRUST_PROXY = '1';
  });

  afterEach(async () => {
    await module?.close();
    module = undefined;
    for (const [key, value] of original) {
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
    original.clear();
  });

  it('resolves every named token as the normalized pure-parser value', async () => {
    module = await Test.createTestingModule({
      imports: [configurationModule()],
    }).compile();

    expect(module.get(appConfig.KEY)).toEqual(parseAppConfig(process.env));
    expect(module.get(databaseConfig.KEY)).toEqual(
      parseDatabaseConfig(process.env),
    );
    expect(module.get(authConfig.KEY)).toEqual(parseAuthConfig(process.env));
    expect(module.get(sessionsConfig.KEY)).toEqual(
      parseSessionsConfig(process.env),
    );
    expect(module.get(geoipConfig.KEY)).toEqual(parseGeoipConfig(process.env));
    expect(module.get(appConfig.KEY)).toMatchObject({
      port: 4100,
      trustProxy: 1,
    });
  });

  it('rejects invalid input before compiling application providers', async () => {
    delete process.env.DATABASE_URL;
    await expect(configurationModule()).rejects.toThrow(
      'DATABASE_URL is required',
    );
  });
});

function configurationModule() {
  return ConfigModule.forRoot({
    isGlobal: true,
    cache: true,
    ignoreEnvFile: true,
    validate: validateEnvironment,
    load: [appConfig, databaseConfig, authConfig, sessionsConfig, geoipConfig],
  });
}
