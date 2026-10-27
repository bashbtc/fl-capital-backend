import { AuthenticationError } from '@nestjs/authentication';
import { AccessTokenVerifierService } from './access-token-verifier.service.js';

const CLAIMS = {
  sub: '7',
  sid: 'cda4d0d8-8bf2-40fb-a1a5-3b89b9b5e815',
  ver: 2,
  amr: ['pwd'],
  exp: 2_000_000_000,
  iat: 1_900_000_000,
};

describe('AccessTokenVerifierService', () => {
  it('returns canonical application claims after cryptographic verification', async () => {
    const fixture = createFixture();
    fixture.verify.mockResolvedValue(CLAIMS);

    await expect(fixture.service.verify('token')).resolves.toBe(CLAIMS);
  });

  it.each([
    ['non-string sub', { ...CLAIMS, sub: 7 }],
    ['non-numeric sub', { ...CLAIMS, sub: 'invalid' }],
    ['zero sub', { ...CLAIMS, sub: '0' }],
    ['missing sid', { ...CLAIMS, sid: undefined }],
    ['malformed sid', { ...CLAIMS, sid: 'not-a-uuid' }],
    ['missing version', { ...CLAIMS, ver: undefined }],
    ['zero version', { ...CLAIMS, ver: 0 }],
    ['non-array amr', { ...CLAIMS, amr: 'pwd' }],
    ['empty amr', { ...CLAIMS, amr: [] }],
    ['missing password method', { ...CLAIMS, amr: ['mfa'] }],
    ['reversed methods', { ...CLAIMS, amr: ['mfa', 'pwd'] }],
    ['duplicate methods', { ...CLAIMS, amr: ['pwd', 'pwd'] }],
    ['non-string method', { ...CLAIMS, amr: ['pwd', 1] }],
    ['unknown method', { ...CLAIMS, amr: ['pwd', 'sms'] }],
  ])('rejects %s claims', async (_label, claims) => {
    const fixture = createFixture();
    fixture.verify.mockResolvedValue(claims);

    await expect(fixture.service.verify('token')).rejects.toEqual(
      new AuthenticationError('Invalid access token claims'),
    );
  });
});

function createFixture() {
  const service = new AccessTokenVerifierService({
    jwt: {
      secret: 'unit-test-jwt-secret-at-least-thirty-two-bytes',
      issuer: 'issuer',
      audience: 'audience',
    },
  } as never);
  const verify = vi.fn();
  Object.defineProperty(service, 'verifier', { value: { verify } });
  return { service, verify };
}
