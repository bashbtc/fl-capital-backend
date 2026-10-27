import { isIP } from 'node:net';
import { isAbsolute } from 'node:path';
import type { EnvironmentSource, TrustProxy } from './configuration.types.js';

export function requiredString(
  environment: EnvironmentSource,
  key: string,
): string {
  const value = environment[key];
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(`${key} is required`);
  }
  return value.trim();
}

export function stringValue(
  environment: EnvironmentSource,
  key: string,
  defaultValue: string,
): string {
  const value = environment[key];
  if (value === undefined || value === null) {
    return defaultValue;
  }
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(`${key} must be a non-empty string`);
  }
  return value.trim();
}

export function nullableString(
  environment: EnvironmentSource,
  key: string,
): string | null {
  const value = environment[key];
  if (value === undefined || value === null || value === '') {
    return null;
  }
  if (typeof value !== 'string') {
    throw new Error(`${key} must be a string`);
  }
  const parsed = value.trim();
  return parsed === '' ? null : parsed;
}

export function booleanValue(
  environment: EnvironmentSource,
  key: string,
  defaultValue: boolean,
): boolean {
  const value = environment[key];
  if (value === undefined || value === null) {
    return defaultValue;
  }
  if (typeof value === 'boolean') {
    return value;
  }
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    if (normalized === 'true') {
      return true;
    }
    if (normalized === 'false') {
      return false;
    }
  }
  throw new Error(`${key} must be either true or false`);
}

export function integerValue(
  environment: EnvironmentSource,
  key: string,
  defaultValue: number,
  minimum: number,
  maximum: number,
): number {
  const value = environment[key];
  let parsed: number;
  if (value === undefined || value === null) {
    parsed = defaultValue;
  } else if (typeof value === 'number') {
    parsed = value;
  } else if (typeof value === 'string' && /^(0|[1-9]\d*)$/.test(value.trim())) {
    parsed = Number(value.trim());
  } else {
    throw new Error(`${key} must be an integer`);
  }
  if (!Number.isSafeInteger(parsed) || parsed < minimum || parsed > maximum) {
    throw new Error(
      `${key} must be an integer between ${minimum} and ${maximum}`,
    );
  }
  return parsed;
}

export function enumValue<const Values extends readonly string[]>(
  environment: EnvironmentSource,
  key: string,
  values: Values,
  defaultValue: Values[number],
): Values[number] {
  const parsed = stringValue(environment, key, defaultValue);
  if (!values.includes(parsed)) {
    throw new Error(`${key} must be one of: ${values.join(', ')}`);
  }
  return parsed;
}

export function exactOrigins(
  environment: EnvironmentSource,
  key = 'FRONTEND_ORIGINS',
): readonly string[] {
  const raw = stringValue(environment, key, 'http://localhost:5173');
  const entries = raw.split(',').map((entry) => entry.trim());
  if (entries.some((entry) => entry === '')) {
    throw new Error(`${key} must not contain empty entries`);
  }
  const origins = entries.map((entry, index) => {
    let parsed: URL;
    try {
      parsed = new URL(entry);
    } catch {
      throw new Error(
        `${key} contains an invalid origin at position ${index + 1}`,
      );
    }
    if (
      !['http:', 'https:'].includes(parsed.protocol) ||
      parsed.username !== '' ||
      parsed.password !== '' ||
      parsed.pathname !== '/' ||
      parsed.search !== '' ||
      parsed.hash !== '' ||
      parsed.origin !== entry
    ) {
      throw new Error(`${key} entries must be exact origins without paths`);
    }
    return parsed.origin;
  });
  return Object.freeze([...new Set(origins)]);
}

export function postgresqlUrl(
  environment: EnvironmentSource,
  key = 'DATABASE_URL',
): string {
  const value = requiredString(environment, key);
  try {
    const parsed = new URL(value);
    if (!['postgres:', 'postgresql:'].includes(parsed.protocol)) {
      throw new Error('unsupported protocol');
    }
  } catch {
    throw new Error(`${key} must be a valid PostgreSQL URL`);
  }
  return value;
}

export function secretValue(
  environment: EnvironmentSource,
  key: string,
  developmentDefault: string,
  production: boolean,
): string {
  const value = production
    ? requiredString(environment, key)
    : stringValue(environment, key, developmentDefault);
  if (Buffer.byteLength(value, 'utf8') < 32) {
    throw new Error(`${key} must contain at least 32 bytes`);
  }
  return value;
}

export function secretList(
  environment: EnvironmentSource,
  key: string,
  developmentDefault: string,
  production: boolean,
): readonly string[] {
  const raw = secretValue(environment, key, developmentDefault, production);
  const values = raw.split(',').map((value) => value.trim());
  if (
    values.some(
      (value) => value === '' || Buffer.byteLength(value, 'utf8') < 32,
    )
  ) {
    throw new Error(`${key} entries must each contain at least 32 bytes`);
  }
  return Object.freeze(values);
}

export function absolutePathOrNull(
  environment: EnvironmentSource,
  key: string,
): string | null {
  const value = nullableString(environment, key);
  if (value !== null && !isAbsolute(value)) {
    throw new Error(`${key} must be an absolute path`);
  }
  return value;
}

export function trustProxyValue(
  environment: EnvironmentSource,
  key = 'TRUST_PROXY',
): TrustProxy {
  const raw = stringValue(environment, key, 'false');
  if (raw === 'true' || raw === 'false') {
    return raw === 'true';
  }
  if (/^(0|[1-9]\d*)$/.test(raw)) {
    const hops = Number(raw);
    if (Number.isSafeInteger(hops)) {
      return hops;
    }
  }
  const entries = raw.split(',').map((entry) => entry.trim());
  if (
    entries.some((entry) => entry === '' || !validProxyExpressionEntry(entry))
  ) {
    throw new Error(
      `${key} must be true, false, a non-negative hop count, or a valid proxy/subnet expression`,
    );
  }
  return entries.join(', ');
}

function validProxyExpressionEntry(value: string): boolean {
  if (['loopback', 'linklocal', 'uniquelocal'].includes(value)) {
    return true;
  }
  const [address, prefix, extra] = value.split('/');
  if (extra !== undefined) {
    return false;
  }
  const version = isIP(address ?? '');
  if (version === 0) {
    return false;
  }
  if (prefix === undefined) {
    return true;
  }
  if (!/^(0|[1-9]\d*)$/.test(prefix)) {
    return false;
  }
  const bits = Number(prefix);
  return bits <= (version === 4 ? 32 : 128);
}
