import { randomUUID } from 'node:crypto';
import { KYC_AUDIT_DEFINITIONS } from './kyc-audit.definitions.js';

describe('KYC audit definitions', () => {
  const details = {
    checkId: randomUUID(),
    personId: 1,
    state: 'queued',
    errorCode: null,
  };
  it('rejects personal payloads and undeclared keys for every action', () => {
    for (const definition of KYC_AUDIT_DEFINITIONS) {
      const input = {
        ...details,
        ...(definition.action.includes('response_')
          ? { exchangeId: randomUUID() }
          : {}),
      };
      expect(definition.parseDetails(input)).toEqual(input);
      expect(() =>
        definition.parseDetails({ ...input, passportNumber: 'private' }),
      ).toThrow();
      expect(() =>
        definition.parseDetails({
          ...input,
          errorCode: 'provider-private-message',
        }),
      ).toThrow();
    }
  });
  it('keeps user disclosure and trusted worker event identities distinct', () => {
    expect(
      KYC_AUDIT_DEFINITIONS.find((d) => d.action === 'customer.kyc_requested')
        ?.actorKinds,
    ).toEqual(['user']);
    expect(
      KYC_AUDIT_DEFINITIONS.find(
        (d) => d.action === 'customer.kyc_response_received',
      )?.actorKinds,
    ).toEqual(['service']);
  });
});
