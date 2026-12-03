import { mkdtemp, readdir, readFile, rm, stat } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { parseCompanyChecksConfig } from './company-checks.config.js';
import {
  interpretFocus,
  validateCompanyIdentifiers,
} from './company-checks.rules.js';
import { FOCUS_POLICY } from './company-checks.types.js';
import { runFocusCli } from './focus-cli.js';
import { FocusClient } from './provider/focus.client.js';

const secret = 'synthetic-focus-test-credential';
const env = { FOCUS_ENABLED: true, FOCUS_API_KEY: secret };
const snapshot = {
  inn: '1234567890',
  ogrn: '1234567890123',
  kpp: null,
  companyName: 'ООО Тест',
  shortName: null,
  legalAddress: null,
};
const subject = { inn: snapshot.inn, ogrn: snapshot.ogrn };
const req = {
  ...subject,
  UL: {
    legalName: { full: 'ООО  ТЕСТ' },
    status: { statusString: 'Действует', dissolving: false },
    heads: [{ fio: 'Тестовый Руководитель' }],
  },
};

afterEach(() => vi.unstubAllGlobals());

it('matches exactly one company and does not infer risks from missing, stale or mistyped markers', () => {
  expect(() => validateCompanyIdentifiers({ inn: '3', ogrn: '' })).toThrow(
    'company_check_subject_invalid',
  );
  expect(interpretFocus('req', [], snapshot).failure).toBe('subject_not_found');
  for (const fixture of [
    [{ ...req, inn: '0000000000' }],
    [{ ...subject, IP: {} }],
    [req, req],
  ]) {
    expect(interpretFocus('req', fixture, snapshot).failure).toBe(
      'subject_mismatch',
    );
  }
  expect(interpretFocus('egrDetails', [subject], snapshot).failure).toBe(
    'invalid_response',
  );
  const result = interpretFocus('req', [req], snapshot);
  expect(result.section?.comparisons).toEqual(
    expect.arrayContaining([
      { field: 'companyName', registryValue: 'ООО  ТЕСТ', status: 'matches' },
      { field: 'kpp', registryValue: null, status: 'unavailable' },
    ]),
  );
  expect(result.section?.facts).toContainEqual({
    name: 'registryStatus',
    value: 'Действует',
  });
  const parsed = interpretFocus(
    'legalAnalytics',
    [
      {
        ...subject,
        legalAnalyticsData: {
          unreliableAddress: { data: false, isActual: true },
          unreliableManager: { data: true, isActual: false },
          unreliableFounder: { data: 'false', isActual: true },
          unreliableGroup: { data: null, isActual: true },
        },
      },
    ],
    snapshot,
  );
  expect(parsed.section?.markers).toEqual(
    expect.arrayContaining([
      { name: 'unreliableAddress', value: false, isActual: true },
      { name: 'unreliableManager', value: null, isActual: false },
      { name: 'unreliableFounder', value: null, isActual: true },
      { name: 'unreliableGroup', value: null, isActual: true },
      { name: 'fnsDisqualified', value: null, isActual: null },
    ]),
  );
});

it('sends the key only in the header and scrubs echoes in both JSON and HTML', async () => {
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json([{ key: 'hidden', text: secret }]))
    .mockResolvedValueOnce(
      new Response('<p>' + secret + '</p>', {
        status: 403,
        headers: { 'content-type': 'text/html' },
      }),
    );
  vi.stubGlobal('fetch', fetcher);
  const client = new FocusClient(parseCompanyChecksConfig(env));
  const actual = await client.request('req', { ogrn: subject.ogrn });
  const [url, options] = fetcher.mock.calls[0]!;
  expect(
    url instanceof URL ? url.href : url instanceof Request ? url.url : url,
  ).toBe('https://focus-api.kontur.ru/api3/req?ogrn=1234567890123');
  expect(options).toMatchObject({
    method: 'GET',
    headers: { key: secret },
    redirect: 'manual',
  });
  expect(actual.json).toEqual([{ key: '[REDACTED]', text: '[REDACTED]' }]);
  expect(actual.failure).toBeNull();
  expect(await client.request('stat')).toMatchObject({
    failure: 'access_or_limit_denied',
    body: '<p>[REDACTED]</p>',
  });
});

it('bounds responses and classifies retry and invalid exchanges', async () => {
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(
      new Response('{}', { status: 429, headers: { 'retry-after': '3' } }),
    )
    .mockResolvedValueOnce(
      new Response('redirect', {
        status: 302,
        headers: { location: 'https://example.com/' },
      }),
    )
    .mockResolvedValueOnce(
      new Response('broken', {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    )
    .mockResolvedValueOnce(
      new Response(Buffer.alloc(FOCUS_POLICY.bodyLimit + 1), {
        headers: { 'content-type': 'application/json' },
      }),
    )
    .mockRejectedValueOnce(new Error('network'));
  vi.stubGlobal('fetch', fetcher);
  const client = new FocusClient(parseCompanyChecksConfig(env));
  expect(await client.request('stat')).toMatchObject({
    failure: 'rate_limited',
    retryAfterMs: 3000,
  });
  expect(await client.request('stat')).toMatchObject({
    status: 302,
    failure: 'invalid_response',
  });
  expect(await client.request('stat')).toMatchObject({
    status: 200,
    failure: 'invalid_response',
  });
  expect(await client.request('stat')).toMatchObject({
    body: null,
    truncated: true,
    failure: 'invalid_response',
  });
  expect(await client.request('stat')).toMatchObject({
    status: null,
    failure: 'unavailable',
  });
  expect(fetcher).toHaveBeenCalledTimes(5);
});

it('makes a live-style stat request by default, saves privately and rejects reports inside Git', async () => {
  const output = await mkdtemp(join(tmpdir(), 'focus-unit-'));
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValue(Response.json([{ key: secret }]));
  vi.stubGlobal('fetch', fetcher);
  const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const runtime = { FOCUS_API_KEY: secret };
  try {
    expect(
      await runFocusCli(['--capabilities', '--output', output], runtime),
    ).toBe(0);
    expect(fetcher).toHaveBeenCalledTimes(1);
    const directory = join(output, (await readdir(output))[0]!);
    const record = join(directory, 'stat.json');
    expect((await stat(directory)).mode & 0o777).toBe(0o700);
    expect((await stat(record)).mode & 0o777).toBe(0o600);
    expect(await readFile(record, 'utf8')).not.toContain(secret);
    expect(JSON.stringify(log.mock.calls)).not.toContain(secret);
    expect(
      await runFocusCli(
        ['--capabilities', '--output', resolve('unsafe-focus-output')],
        runtime,
      ),
    ).toBe(1);
    expect(await runFocusCli(['--capabilities', '--live'], runtime)).toBe(2);
    expect(fetcher).toHaveBeenCalledTimes(1);
  } finally {
    await rm(output, { recursive: true, force: true });
  }
});
