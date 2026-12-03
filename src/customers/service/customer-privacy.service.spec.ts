import { CustomerPrivacyService } from './customer-privacy.service.js';
describe('CustomerPrivacyService', () => {
  const old = 'first-customer-key-for-isolated-tests-only',
    fresh = 'second-customer-key-for-isolated-tests-only';
  it('encrypts randomized authenticated ciphertext bound to the customer resource', () => {
    const privacy = new CustomerPrivacyService({ encryptionKeys: [old] });
    const one = privacy.encrypt({ number: 'AB123' }, 'identity:1:2'),
      two = privacy.encrypt({ number: 'AB123' }, 'identity:1:2');
    expect(one).not.toContain('AB123');
    expect(one).not.toBe(two);
    expect(privacy.decrypt(one, 'identity:1:2')).toEqual({ number: 'AB123' });
    expect(() => privacy.decrypt(one, 'identity:2:2')).toThrow(
      'customer_private_data_unavailable',
    );
  });
  it('reads old data during key rotation and rejects tampering or missing keys safely', () => {
    const original = new CustomerPrivacyService({
      encryptionKeys: [old],
    }).encrypt({ address: 'Private' }, 'consent:1:2');
    const rotated = new CustomerPrivacyService({
      encryptionKeys: [fresh, old],
    });
    expect(rotated.decrypt(original, 'consent:1:2')).toEqual({
      address: 'Private',
    });
    expect(() =>
      new CustomerPrivacyService({ encryptionKeys: [fresh] }).decrypt(
        original,
        'consent:1:2',
      ),
    ).toThrow('customer_private_data_unavailable');
    const pieces = original.split('.');
    pieces[3] = Buffer.alloc(16).toString('base64url');
    expect(() => rotated.decrypt(pieces.join('.'), 'consent:1:2')).toThrow(
      'customer_private_data_unavailable',
    );
    for (const value of [
      '',
      'v2.foo.bar',
      'v1.unknown.nonce.tag.payload',
      'v1.a.b.c.d.extra',
    ])
      expect(() => rotated.decrypt(value, 'consent:1:2')).toThrow(
        'customer_private_data_unavailable',
      );
  });
});
