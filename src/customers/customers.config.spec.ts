import { parseCustomersConfig } from './customers.config.js';
describe('customer configuration', () => {
  it('requires a separate production key and supports ordered rotation', () => {
    expect(() => parseCustomersConfig({ NODE_ENV: 'production' })).toThrow(
      'CUSTOMER_PII_KEYS is required',
    );
    expect(
      parseCustomersConfig({
        NODE_ENV: 'production',
        CUSTOMER_PII_KEYS: 'x'.repeat(40) + ',' + 'y'.repeat(40),
      }).encryptionKeys,
    ).toHaveLength(2);
    expect(() =>
      parseCustomersConfig({
        NODE_ENV: 'production',
        CUSTOMER_PII_KEYS: 'sensitive-short-key',
      }),
    ).toThrow('at least 32 bytes');
  });
  it('has an explicitly development-only key', () => {
    expect(
      parseCustomersConfig({ NODE_ENV: 'test' }).encryptionKeys[0],
    ).toContain('local-only-customer');
  });
});
