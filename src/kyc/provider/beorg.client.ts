import { Inject, Injectable } from '@nestjs/common';
import { kycConfig, type RegisteredKycConfig } from '../kyc.config.js';
import { KycError, type KycErrorCode } from '../kyc.errors.js';
import type { KycSnapshot } from '../kyc.types.js';

const BASE = 'https://api.beorg.ru';
const RESULT_LIMIT = 2 * 1024 * 1024;

export interface BeorgExchange {
  operation: 'submit' | 'result';
  responseStatus: number | null;
  responseBody: string | null;
  receivedAt: string;
  errorCode: KycErrorCode | null;
  truncated: boolean;
}
export type BeorgExchangeRecorder = (exchange: BeorgExchange) => Promise<void>;

@Injectable()
export class BeorgClient {
  constructor(
    @Inject(kycConfig.KEY) private readonly config: RegisteredKycConfig,
  ) {}

  async submit(
    checkId: string,
    snapshot: KycSnapshot,
    bytes: Buffer,
    record: BeorgExchangeRecorder,
  ): Promise<string> {
    const sites = [
      'eu_sanctions',
      'un_consolidated_list',
      'ofac',
      'foreign_agent',
    ];
    if (snapshot.documentType === 'PASSPORT') sites.unshift('gosuslugi');
    const result = await this.request(
      '/api/bescan/add_document/',
      {
        project_id: this.config.projectId,
        images: [bytes.toString('base64')],
        additional_data: { check_id: checkId },
        process_info: [
          {
            key: 'IDENTITY',
            type: snapshot.documentType,
            options: {
              stages: ['verification', 'fraud_check', 'external_sites_check'],
              stages_settings: { external_sites_check: { list: sites } },
            },
          },
        ],
      },
      true,
      record,
    );
    if (
      !result ||
      typeof result !== 'object' ||
      !('document_id' in result) ||
      typeof result.document_id !== 'string' ||
      !/^[A-Za-z0-9_-]{1,100}$/u.test(result.document_id)
    )
      throw new KycError('kyc_submission_uncertain');
    return result.document_id;
  }

  async result(
    documentId: string,
    record: BeorgExchangeRecorder,
  ): Promise<unknown> {
    if (!/^[A-Za-z0-9_-]{1,100}$/u.test(documentId))
      throw new KycError('kyc_provider_response_invalid');
    // Beorg accepts body authentication for POST: never put credentials into a URL.
    return this.request(
      `/api/document/result/${encodeURIComponent(documentId)}`,
      {},
      false,
      record,
    );
  }

  private async request(
    path: string,
    body: object,
    submitting: boolean,
    record: BeorgExchangeRecorder,
  ): Promise<unknown> {
    if (
      !this.config.enabled ||
      !this.config.token ||
      !this.config.machineUid ||
      !this.config.projectId
    )
      throw new KycError('kyc_disabled');
    let response: Response;
    try {
      response = await fetch(`${BASE}${path}`, {
        method: 'POST',
        redirect: 'manual',
        signal: AbortSignal.timeout(this.config.requestTimeoutMs),
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...body,
          token: this.config.token,
          machine_uid: this.config.machineUid,
        }),
      });
    } catch {
      const errorCode = submitting
        ? 'kyc_submission_uncertain'
        : 'kyc_provider_unavailable';
      await record({
        operation: submitting ? 'submit' : 'result',
        responseStatus: null,
        responseBody: null,
        receivedAt: new Date().toISOString(),
        errorCode,
        truncated: false,
      });
      throw new KycError(errorCode);
    }
    const reader = response.body?.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0,
      truncated = false,
      incomplete = false;
    try {
      while (reader) {
        const item = await reader.read();
        if (item.done) break;
        const remaining = RESULT_LIMIT - total;
        chunks.push(item.value.subarray(0, remaining));
        total += Math.min(item.value.byteLength, remaining);
        if (item.value.byteLength > remaining) {
          truncated = true;
          break;
        }
      }
    } catch {
      incomplete = true;
    } finally {
      await reader?.cancel().catch(() => undefined);
    }
    const raw = Buffer.concat(chunks).toString('utf8');
    let recordedRaw = raw;
    for (const credential of [
      this.config.token,
      this.config.machineUid,
      this.config.projectId,
    ])
      if (credential)
        recordedRaw = recordedRaw.replaceAll(credential, '[REDACTED]');
    let errorCode: KycErrorCode | null = null,
      value: unknown = null;
    const pending = !submitting && [404, 425].includes(response.status);
    if (truncated || incomplete)
      errorCode = submitting
        ? 'kyc_submission_uncertain'
        : 'kyc_provider_response_invalid';
    else if (!response.ok && !pending)
      errorCode = [400, 401, 402, 403, 415].includes(response.status)
        ? 'kyc_provider_configuration'
        : submitting && response.status !== 429
          ? 'kyc_submission_uncertain'
          : 'kyc_provider_unavailable';
    else if (!pending) {
      try {
        value = JSON.parse(raw) as unknown;
      } catch {
        errorCode = submitting
          ? 'kyc_submission_uncertain'
          : 'kyc_provider_response_invalid';
      }
    }
    // Recording is deliberately outside the network catch: persistence failures
    // must not be hidden or reclassified as provider failures.
    await record({
      operation: submitting ? 'submit' : 'result',
      responseStatus: response.status,
      responseBody: recordedRaw,
      receivedAt: new Date().toISOString(),
      errorCode,
      truncated: truncated || incomplete,
    });
    if (errorCode) throw new KycError(errorCode);
    return value;
  }
}
