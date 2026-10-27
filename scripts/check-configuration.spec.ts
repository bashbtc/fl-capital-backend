import {
  documentedEnvironmentKeys,
  environmentDocumentationViolations,
  findRawEnvironmentViolations,
} from './check-configuration.js';

describe('configuration boundary check', () => {
  it('rejects raw environment reads outside designated boundaries', () => {
    expect(
      findRawEnvironmentViolations(
        'const port = process.env.PORT;',
        'src/service/example.service.ts',
      ),
    ).toEqual([
      expect.objectContaining({
        message: expect.stringContaining('restricted'),
      }),
    ]);
    expect(
      findRawEnvironmentViolations(
        'parseAppConfig(process.env);',
        'src/config/app.config.ts',
      ),
    ).toEqual([]);
  });

  it('extracts documented keys and reports ownership drift', () => {
    expect(
      documentedEnvironmentKeys('# group\nNODE_ENV=test\nPORT=3000'),
    ).toEqual(['NODE_ENV', 'PORT']);
    expect(environmentDocumentationViolations([])).toContain(
      'NODE_ENV is owned but missing from .env.example',
    );
  });
});
