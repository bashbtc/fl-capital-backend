import { Inject, Injectable } from '@nestjs/common';
import {
  companyChecksConfig,
  type RegisteredCompanyChecksConfig,
} from '../company-checks.config.js';
import {
  FOCUS_METHODS,
  FOCUS_ORIGIN,
  FOCUS_POLICY,
  type FocusExchange,
  type FocusFailure,
  type FocusMethod,
} from '../company-checks.types.js';

const authField =
  /^(?:key|api[-_]?key|authorization|proxy-authorization|token|access[-_]?token|secret|cookie|set-cookie)$/iu;

export function scrubFocusBody(
  body: string,
  key: string,
): { body: string; json: unknown } {
  const clean = (value: string) => {
    const hexSafe = encodeURIComponent(key);
    const jsonSafe = JSON.stringify(key).slice(1, -1);
    return [
      ...new Set([key, hexSafe, jsonSafe, encodeURIComponent(hexSafe)]),
    ].reduce((str, secret) => str.replaceAll(secret, '[REDACTED]'), value);
  };
  try {
    const json: unknown = JSON.parse(body, (name, value: unknown) =>
      authField.test(name)
        ? '[REDACTED]'
        : typeof value === 'string'
          ? clean(value)
          : value,
    );
    const serialized = clean(JSON.stringify(json));
    return { body: serialized, json: JSON.parse(serialized) as unknown };
  } catch {
    return { body: clean(body), json: undefined };
  }
}

function retryAfter(value: string | null, now: number): number | null {
  if (!value) return null;
  const ms = /^\d{1,10}$/u.test(value)
    ? Number(value) * 1000
    : Date.parse(value) - now;
  return Number.isFinite(ms) && ms > 0 ? Math.min(ms, 24 * 60 * 60_000) : null;
}

function classify(status: number): FocusFailure | null {
  if (status === 200) return null;
  if (status === 403 || status === 401) return 'access_or_limit_denied';
  if (status === 429) return 'rate_limited';
  if (status >= 500) return 'unavailable';
  if (status === 400) return 'invalid_request';
  return 'invalid_response';
}

function contentType(input: string | null): FocusExchange['contentType'] {
  const value = input?.split(';')[0]?.trim().toLowerCase();
  if (
    value === 'application/json' ||
    value === 'text/html' ||
    value === 'text/plain'
  )
    return value;
  return value ? 'other' : null;
}

async function readBounded(
  response: Response,
): Promise<{ text: string; truncated: boolean }> {
  const reader = response.body?.getReader();
  if (!reader) return { text: '', truncated: false };
  const pieces: Uint8Array[] = [];
  let length = 0;
  while (true) {
    const chunk = await reader.read();
    if (chunk.done)
      return {
        text: Buffer.concat(pieces, length).toString('utf8'),
        truncated: false,
      };
    if (length + chunk.value.byteLength > FOCUS_POLICY.bodyLimit) {
      // Never save a truncated prefix which might end halfway through a secret.
      void reader.cancel().catch(() => {});
      return { text: '', truncated: true };
    }
    pieces.push(chunk.value);
    length += chunk.value.byteLength;
  }
}

@Injectable()
export class FocusClient {
  constructor(
    @Inject(companyChecksConfig.KEY)
    private readonly config: RegisteredCompanyChecksConfig,
  ) {}

  async request(
    method: FocusMethod | 'stat',
    subject?: { ogrn: string } | { inn: string },
  ): Promise<FocusExchange> {
    const key = this.config.apiKey;
    if (!this.config.enabled || !key)
      throw new Error('Focus client is not enabled');
    const url = new URL('/api3/' + method, FOCUS_ORIGIN);
    if (method !== 'stat') {
      if (!FOCUS_METHODS.includes(method) || !subject)
        throw new Error('Invalid Focus request');
      if ('ogrn' in subject && /^\d{13}$/u.test(subject.ogrn))
        url.searchParams.set('ogrn', subject.ogrn);
      else if (
        method === 'req' &&
        'inn' in subject &&
        /^(?:\d{10}|\d{12})$/u.test(subject.inn)
      )
        url.searchParams.set('inn', subject.inn);
      else throw new Error('Invalid Focus subject');
    }
    const signal = AbortSignal.timeout(this.config.timeoutMs);
    let status: number | null = null;
    let type: FocusExchange['contentType'] = null;
    let receivedAt: Date | null = null;
    let wait: number | null = null;
    try {
      const response = await fetch(url, {
        method: 'GET',
        redirect: 'manual',
        signal,
        headers: { key, accept: 'application/json' },
      });
      status = response.status;
      receivedAt = new Date();
      type = contentType(response.headers.get('content-type'));
      wait = retryAfter(
        response.headers.get('retry-after'),
        receivedAt.getTime(),
      );
      const { text, truncated } = await readBounded(response);
      const clean = text
        ? scrubFocusBody(text, key)
        : { body: null, json: undefined };
      const failure =
        classify(status) ??
        (truncated || type !== 'application/json' || !Array.isArray(clean.json)
          ? 'invalid_response'
          : null);
      return {
        status,
        contentType: type,
        failure,
        retryAfterMs: wait,
        truncated,
        ...clean,
        receivedAt,
      };
    } catch {
      return {
        status,
        contentType: type,
        failure: signal.aborted ? 'timeout' : 'unavailable',
        retryAfterMs: wait,
        truncated: false,
        body: null,
        json: undefined,
        receivedAt,
      };
    }
  }
}
