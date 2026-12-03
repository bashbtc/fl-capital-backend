import { isUUID } from 'class-validator';

export function auditObject(input: unknown): Record<string, unknown> {
  if (
    !input ||
    typeof input !== 'object' ||
    Array.isArray(input) ||
    ![Object.prototype, null].includes(Object.getPrototypeOf(input))
  ) {
    throw new Error('Invalid audit object');
  }
  return input as Record<string, unknown>;
}

export function auditKeys(
  input: Record<string, unknown>,
  allowed: readonly string[],
): void {
  if (Object.keys(input).some((key) => !allowed.includes(key)))
    throw new Error('Unexpected audit field');
}

export function auditIdentifier(input: unknown, max: number): string {
  if (
    typeof input !== 'string' ||
    !input.length ||
    input.length > max ||
    input !== input.trim()
  )
    throw new Error('Invalid audit identifier');
  for (const character of input) {
    const code = character.charCodeAt(0);
    if (code <= 0x1f || code === 0x7f)
      throw new Error('Invalid audit identifier');
  }
  return input;
}

export function auditUserId(input: unknown): number {
  if (
    typeof input !== 'number' ||
    !Number.isInteger(input) ||
    input < 1 ||
    input > 2_147_483_647
  )
    throw new Error('Invalid audit user ID');
  return input;
}

export function auditResourceUserId(input: unknown): string {
  const value = auditIdentifier(input, 10);
  if (!/^[1-9]\d*$/u.test(value)) throw new Error('Invalid audit resource ID');
  auditUserId(Number(value));
  return value;
}

export function auditUuid(input: unknown): string {
  if (typeof input !== 'string' || !isUUID(input))
    throw new Error('Invalid audit session ID');
  return input;
}

const SECRET_KEY =
  /authorization|password|secret|token|cookie|credential|totp|mfa.?code|encryption.?key/iu;

/** Secondary guard after feature allowlisting. Values never appear in errors. */
export function redactAuditDetails(input: unknown, depth = 0): unknown {
  if (depth > 20) throw new Error('Audit details nesting limit exceeded');
  if (input === null || typeof input === 'string' || typeof input === 'boolean')
    return input;
  if (typeof input === 'number' && Number.isSafeInteger(input)) return input;
  if (Array.isArray(input))
    return input.map((value) => redactAuditDetails(value, depth + 1));
  if (
    input &&
    typeof input === 'object' &&
    Object.getPrototypeOf(input) === Object.prototype
  ) {
    return Object.fromEntries(
      Object.entries(input).map(([key, value]) => [
        key,
        SECRET_KEY.test(key)
          ? '[REDACTED]'
          : redactAuditDetails(value, depth + 1),
      ]),
    );
  }
  throw new Error('Invalid audit JSON value');
}
