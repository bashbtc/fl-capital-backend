import { mkdtemp, writeFile, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runBeorgCli } from './beorg-cli.js';

describe('Beorg diagnostic CLI', () => {
  let directory: string;
  const environment = {
    BEORG_TOKEN: 'synthetic-token',
    BEORG_MACHINE_UID: 'synthetic-machine',
    BEORG_PROJECT_ID: 'synthetic-project',
    BEORG_POLL_INTERVAL_SECONDS: '5',
  };
  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'beorg-cli-'));
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(async () => {
    vi.unstubAllGlobals();
    await rm(directory, { recursive: true, force: true });
  });
  async function input() {
    const file = join(directory, 'passport.jpg'),
      bytes = Buffer.alloc(12000, 1);
    bytes[0] = 0xff;
    bytes[1] = 0xd8;
    await writeFile(file, bytes);
    return file;
  }
  it('explains usage and rejects invalid input without network access', async () => {
    const fetcher = vi.fn();
    vi.stubGlobal('fetch', fetcher);
    expect(await runBeorgCli(['--help'], {})).toBe(0);
    for (const args of [
      [],
      ['--unknown', 'value'],
      ['--file', 'x', '--type', 'ID_CARD'],
      ['--file', 'x', '--timeout-seconds', '5'],
    ])
      expect(await runBeorgCli(args, environment)).toBe(1);
    expect(fetcher).not.toHaveBeenCalled();
  });
  it('retains the full result and every HTTP exchange with private permissions', async () => {
    const file = await input(),
      output = join(directory, 'results');
    const raw = {
      document_id: 's-cli',
      documents: [
        {
          key: 'IDENTITY',
          type: 'PASSPORT',
          data: { FirstName: 'Синтетический' },
          broken: false,
          metadata: {
            check_result: { details: { logic: { status: 'Approved' } } },
          },
        },
      ],
    };
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(new Response('{"document_id":"s-cli"}'))
      .mockResolvedValueOnce(new Response(JSON.stringify(raw)));
    vi.stubGlobal('fetch', fetcher);
    expect(
      await runBeorgCli(['--file', file, '--output', output], environment),
    ).toBe(0);
    const manifest = JSON.parse(
      await readFile(join(output, 'manifest.json'), 'utf8'),
    ) as {
      attempts: Array<{
        attemptId: string;
        state: string;
        httpStatuses: number[];
      }>;
    };
    const attempt = manifest.attempts[0]!;
    expect(attempt).toMatchObject({
      state: 'completed',
      httpStatuses: [200, 200],
    });
    const saved = join(output, attempt.attemptId, 'result.json');
    expect(JSON.parse(await readFile(saved, 'utf8'))).toEqual(raw);
    expect((await stat(saved)).mode & 0o777).toBe(0o600);
    expect((await stat(output)).mode & 0o777).toBe(0o700);
    expect(fetcher).toHaveBeenCalledTimes(2);
  }, 30_000); // Real writes and the configured polling interval must finish before cleanup.
  it('preserves a plan rejection without claiming successful verification', async () => {
    const file = await input(),
      output = join(directory, 'results');
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response('{"error":{"type":"Payment Required"}}', {
          status: 402,
        }),
      ),
    );
    expect(
      await runBeorgCli(['--file', file, '--output', output], environment),
    ).toBe(2);
    const manifest = JSON.parse(
      await readFile(join(output, 'manifest.json'), 'utf8'),
    ) as { attempts: unknown[] };
    expect(manifest.attempts[0]).toMatchObject({
      state: 'failed',
      errorCode: 'kyc_provider_configuration',
      httpStatuses: [402],
    });
  });
  it('does not retry a submission with an unknown transport outcome', async () => {
    const file = await input(),
      fetcher = vi
        .fn()
        .mockRejectedValue(new Error('transport private detail'));
    vi.stubGlobal('fetch', fetcher);
    expect(
      await runBeorgCli(
        ['--file', file, '--output', join(directory, 'results')],
        environment,
      ),
    ).toBe(2);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it('rejects output inside the repository and skips unsupported files', async () => {
    const file = await input();
    vi.stubGlobal('fetch', vi.fn());
    expect(
      await runBeorgCli(
        [
          '--file',
          file,
          '--output',
          join(process.cwd(), '.private-beorg-probe'),
        ],
        environment,
      ),
    ).toBe(1);
    const invalid = join(directory, 'invalid.txt');
    await writeFile(invalid, 'x'.repeat(12000));
    expect(
      await runBeorgCli(
        ['--file', invalid, '--output', join(directory, 'results')],
        environment,
      ),
    ).toBe(2);
    expect(fetch).not.toHaveBeenCalled();
  });
});
