import {
  auditIdentifier,
  auditKeys,
  auditObject,
  auditResourceUserId,
  auditUserId,
  auditUuid,
  redactAuditDetails,
} from './audit-input.js';

describe('auditObject', () => {
  it('accepts plain and null-prototype records without copying them', () => {
    const plain = { safe: true };
    const nullPrototype = Object.create(null) as Record<string, unknown>;
    expect(auditObject(plain)).toBe(plain);
    expect(auditObject(nullPrototype)).toBe(nullPrototype);
  });

  it.each([null, undefined, [], 'object', 1, new Date(), new Map()])(
    'rejects values that are not plain records',
    (input) => {
      expect(() => auditObject(input)).toThrow('Invalid audit object');
    },
  );

  it('rejects class instances', () => {
    class Input {
      safe = true;
    }
    expect(() => auditObject(new Input())).toThrow('Invalid audit object');
  });
});

describe('auditKeys', () => {
  it('accepts only allowed own enumerable fields', () => {
    expect(() => auditKeys({ role: 'user' }, ['role'])).not.toThrow();
    expect(() => auditKeys({}, [])).not.toThrow();
    expect(() => auditKeys({ password: 'hidden' }, ['role'])).toThrow(
      'Unexpected audit field',
    );
  });
});

describe('auditIdentifier', () => {
  it('accepts nonempty identifiers up to the exact length bound', () => {
    expect(auditIdentifier('request-1', 9)).toBe('request-1');
    expect(auditIdentifier('Ж🙂', 3)).toBe('Ж🙂');
  });

  it.each([undefined, null, 1, '', ' padded', 'padded ', 'long'])(
    'rejects invalid identifiers without echoing input',
    (input) => {
      expect(() => auditIdentifier(input, 3)).toThrow(
        new Error('Invalid audit identifier'),
      );
    },
  );

  it.each([...Array.from({ length: 32 }, (_, code) => code), 127])(
    'rejects embedded ASCII control code %i',
    (code) => {
      expect(() =>
        auditIdentifier(`request${String.fromCharCode(code)}id`, 128),
      ).toThrow('Invalid audit identifier');
    },
  );

  it('preserves printable characters next to the control-code boundaries', () => {
    const input = 'request !~\u0080';
    expect(auditIdentifier(input, 128)).toBe(input);
  });
});

describe('auditUserId', () => {
  it.each([1, 2_147_483_647])(
    'accepts a PostgreSQL positive integer',
    (input) => {
      expect(auditUserId(input)).toBe(input);
    },
  );

  it.each([
    undefined,
    null,
    '1',
    0,
    -1,
    1.5,
    Number.NaN,
    Infinity,
    2_147_483_648,
  ])('rejects values outside the user ID domain', (input) => {
    expect(() => auditUserId(input)).toThrow('Invalid audit user ID');
  });
});

describe('auditResourceUserId', () => {
  it.each(['1', '2147483647'])('accepts canonical user ID strings', (input) => {
    expect(auditResourceUserId(input)).toBe(input);
  });

  it.each(['0', '01', '-1', '1.0', '1e2', '2147483648', '10000000000', 1])(
    'rejects noncanonical or out-of-range resource IDs',
    (input) => {
      expect(() => auditResourceUserId(input)).toThrow();
    },
  );
});

describe('auditUuid', () => {
  it('accepts valid session UUIDs', () => {
    const input = 'b757dfd8-c485-4cdf-8a71-64b5e4a08416';
    expect(auditUuid(input)).toBe(input);
  });

  it.each([undefined, null, 1, '', 'session', 'b757dfd8-c485-4cdf-8a71'])(
    'rejects invalid session identifiers',
    (input) => {
      expect(() => auditUuid(input)).toThrow('Invalid audit session ID');
    },
  );
});

describe('redactAuditDetails', () => {
  it('redacts nested credential keys and preserves safe facts without mutating input', () => {
    const input = {
      status: 'active',
      rows: [{ passwordHash: 'hidden', count: 2 }],
      nested: { token: 'hidden' },
      missing: null,
      enabled: true,
    };
    expect(redactAuditDetails(input)).toEqual({
      status: 'active',
      rows: [{ passwordHash: '[REDACTED]', count: 2 }],
      nested: { token: '[REDACTED]' },
      missing: null,
      enabled: true,
    });
    expect(input.nested.token).toBe('hidden');
  });
  it.each([
    undefined,
    1.5,
    Number.NaN,
    Number.POSITIVE_INFINITY,
    2 ** 53,
    new Date(),
    () => 'value',
  ])('rejects unsafe JSON values', (value) => {
    expect(() => redactAuditDetails(value)).toThrow();
  });
  it('bounds nesting before recursion can exhaust the stack', () => {
    let input: unknown = {};
    for (let i = 0; i < 22; i++) input = { nested: input };
    expect(() => redactAuditDetails(input)).toThrow('nesting limit');
  });
});
