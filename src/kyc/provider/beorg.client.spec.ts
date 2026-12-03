import { BeorgClient, type BeorgExchange } from './beorg.client.js';
import { parseKycConfig } from '../kyc.config.js';
import type { KycSnapshot } from '../kyc.types.js';

describe('BeorgClient', () => {
  const config = parseKycConfig({
    BEORG_ENABLED: true,
    BEORG_TOKEN: 'synthetic-secret-token',
    BEORG_MACHINE_UID: 'synthetic-machine',
    BEORG_PROJECT_ID: 'synthetic-project',
  });
  const snapshot: KycSnapshot = { documentType: 'PASSPORT', fields: {} };
  const record = vi.fn<(exchange: BeorgExchange) => Promise<void>>(
      async () => {},
    ),
    fetcher = vi.fn<typeof fetch>();
  const client = new BeorgClient(config);
  beforeEach(() => {
    vi.stubGlobal('fetch', fetcher);
    record.mockClear();
    fetcher.mockReset();
  });
  afterEach(() => vi.unstubAllGlobals());
  it('sends credentials only in POST body and records the submission response', async () => {
    fetcher.mockResolvedValue(
      new Response(JSON.stringify({ document_id: 's-test' })),
    );
    expect(
      await client.submit('check', snapshot, Buffer.from('scan'), record),
    ).toBe('s-test');
    const [url, options] = fetcher.mock.calls[0]!;
    expect(url).toBe('https://api.beorg.ru/api/bescan/add_document/');
    expect(options).toMatchObject({ method: 'POST', redirect: 'manual' });
    const body = JSON.parse(options?.body as string) as Record<string, unknown>;
    expect(body).toMatchObject({
      token: config.token,
      machine_uid: config.machineUid,
      images: [Buffer.from('scan').toString('base64')],
    });
    expect(record).toHaveBeenCalledWith(
      expect.objectContaining({
        operation: 'submit',
        responseStatus: 200,
        errorCode: null,
      }),
    );
  });
  it('does not request Gosuslugi for foreign documents', async () => {
    fetcher.mockResolvedValue(new Response('{"document_id":"s-foreign"}'));
    await client.submit(
      'check',
      { documentType: 'PASSPORT_FRGN', fields: {} },
      Buffer.from('scan'),
      record,
    );
    expect(fetcher.mock.calls[0]?.[1]?.body).not.toContain('gosuslugi');
  });
  it('uses POST with body credentials for polling too', async () => {
    fetcher.mockResolvedValue(new Response('{"documents":[]}'));
    await client.result('s-test', record);
    expect(fetcher.mock.calls[0]?.[0]).toBe(
      'https://api.beorg.ru/api/document/result/s-test',
    );
    expect(fetcher.mock.calls[0]?.[1]?.method).toBe('POST');
  });
  it.each([404, 425])(
    'records pending HTTP %i without submitting again',
    async (status) => {
      fetcher.mockResolvedValue(new Response('', { status }));
      expect(await client.result('s-test', record)).toBeNull();
      expect(record).toHaveBeenCalledWith(
        expect.objectContaining({ responseStatus: status, errorCode: null }),
      );
      expect(fetcher).toHaveBeenCalledTimes(1);
    },
  );
  it.each([400, 401, 402, 403, 415])(
    'records configuration error HTTP %i with its response body',
    async (status) => {
      fetcher.mockResolvedValue(
        new Response('{"error":{"type":"Payment Required"}}', { status }),
      );
      await expect(
        client.submit('id', snapshot, Buffer.from('scan'), record),
      ).rejects.toMatchObject({ code: 'kyc_provider_configuration' });
      expect(record).toHaveBeenCalledWith(
        expect.objectContaining({
          responseStatus: status,
          responseBody: '{"error":{"type":"Payment Required"}}',
        }),
      );
    },
  );
  it('redacts credentials before journaling, while parsing the original response', async () => {
    fetcher.mockResolvedValue(
      new Response(
        JSON.stringify({
          document_id: 's-test',
          echo: [config.token, config.machineUid, config.projectId],
        }),
      ),
    );
    await client.submit('id', snapshot, Buffer.from('scan'), record);
    const value = record.mock.calls[0]?.[0];
    expect(JSON.stringify(value)).not.toContain(config.token!);
    expect(JSON.stringify(value)).toContain('[REDACTED]');
  });
  it('keeps transport failure on submission uncertain without retry', async () => {
    fetcher.mockRejectedValue(new Error('private network details'));
    await expect(
      client.submit('id', snapshot, Buffer.from('scan'), record),
    ).rejects.toMatchObject({ code: 'kyc_submission_uncertain' });
    expect(record).toHaveBeenCalledWith(
      expect.objectContaining({ responseStatus: null, responseBody: null }),
    );
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it.each([302, 500])(
    'treats submission HTTP %i as uncertain and never follows redirects',
    async (status) => {
      fetcher.mockResolvedValue(new Response('', { status }));
      await expect(
        client.submit('id', snapshot, Buffer.from('scan'), record),
      ).rejects.toMatchObject({ code: 'kyc_submission_uncertain' });
    },
  );
  it('distinguishes rate rejection from an unknown submission', async () => {
    fetcher.mockResolvedValue(new Response('', { status: 429 }));
    await expect(
      client.submit('id', snapshot, Buffer.from('scan'), record),
    ).rejects.toMatchObject({ code: 'kyc_provider_unavailable' });
  });
  it.each(['invalid json', '{}', '{"document_id":"../private"}'])(
    'rejects unusable acknowledgements without resubmission',
    async (raw) => {
      fetcher.mockResolvedValue(new Response(raw));
      await expect(
        client.submit('id', snapshot, Buffer.from('scan'), record),
      ).rejects.toMatchObject({ code: 'kyc_submission_uncertain' });
    },
  );
  it('rejects oversized responses and records that they were truncated', async () => {
    fetcher.mockResolvedValue(new Response('x'.repeat(2 * 1024 * 1024 + 1)));
    await expect(client.result('s-test', record)).rejects.toMatchObject({
      code: 'kyc_provider_response_invalid',
    });
    expect(record).toHaveBeenCalledWith(
      expect.objectContaining({ truncated: true }),
    );
  });
  it('does not disguise journal errors as network errors', async () => {
    fetcher.mockResolvedValue(new Response('{"document_id":"s-test"}'));
    record.mockRejectedValueOnce(new Error('journal unavailable'));
    await expect(
      client.submit('id', snapshot, Buffer.from('scan'), record),
    ).rejects.toThrow('journal unavailable');
  });
  it('rejects disabled calls and invalid document identifiers before network access', async () => {
    await expect(
      new BeorgClient(parseKycConfig({})).result('s-test', record),
    ).rejects.toMatchObject({ code: 'kyc_disabled' });
    await expect(client.result('../bad', record)).rejects.toMatchObject({
      code: 'kyc_provider_response_invalid',
    });
    expect(fetcher).not.toHaveBeenCalled();
  });
});
