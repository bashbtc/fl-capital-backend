import {
  readFile,
  writeFile,
  mkdir,
  readdir,
  stat,
  realpath,
} from 'node:fs/promises';
import { join, resolve, basename } from 'node:path';
import { homedir } from 'node:os';
import { randomUUID, createHash } from 'node:crypto';
import { parseKycConfig } from './kyc.config.js';
import { BeorgClient, type BeorgExchange } from './provider/beorg.client.js';
import { parseBeorgReport } from './kyc-rules.js';
import type { EnvironmentSource } from '../config/configuration.types.js';

interface CliAttempt {
  attemptId: string;
  file: string;
  documentType: 'PASSPORT' | 'PASSPORT_FRGN';
  sha256: string;
  state: 'processing' | 'completed' | 'failed' | 'uncertain';
  providerId: string | null;
  errorCode: string | null;
  exchanges: number;
  httpStatuses: (number | null)[];
  broken?: boolean;
  recognizedFields?: string[];
  checks?: unknown;
}
const pause = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));
async function privateJson(path: string, value: unknown): Promise<void> {
  await writeFile(path, JSON.stringify(value, null, 2) + '\n', { mode: 0o600 });
}

/** Diagnostic batches use the production adapter and retain every response. */
export async function runBeorgCli(
  args: string[],
  environment: EnvironmentSource,
): Promise<number> {
  if (args.includes('--help')) {
    console.log(
      'npm run beorg:check -- --credentials-file ../beorg.txt --directory ../passports [--type PASSPORT|PASSPORT_FRGN] [--type-map filename=PASSPORT_FRGN] [--timeout-seconds 600] [--output DIR]',
    );
    return 0;
  }
  let output: string | undefined;
  try {
    const options = new Map<string, string[]>();
    const allowed = [
      '--credentials-file',
      '--directory',
      '--file',
      '--type',
      '--type-map',
      '--timeout-seconds',
      '--output',
    ];
    for (let i = 0; i < args.length; i += 2) {
      const key = args[i]!,
        value = args[i + 1];
      if (!allowed.includes(key) || !value || value.startsWith('--'))
        throw new Error('Invalid CLI arguments');
      options.set(key, [...(options.get(key) ?? []), value]);
    }
    const one = (key: string) => options.get(key)?.at(-1);
    if (!!one('--directory') === !!one('--file'))
      throw new Error('Specify exactly one input');
    const configSource: Record<string, unknown> = {
      ...environment,
      BEORG_ENABLED: true,
      BEORG_REQUEST_TIMEOUT_MS: 60000,
    };
    const credentialFile = one('--credentials-file');
    if (credentialFile) {
      const content = await readFile(resolve(credentialFile), 'utf8');
      for (const [field, key] of [
        ['token', 'BEORG_TOKEN'],
        ['machine_uid', 'BEORG_MACHINE_UID'],
        ['project_id', 'BEORG_PROJECT_ID'],
      ] as const) {
        const match = content.match(
          new RegExp(
            '^\\s*["\']?' + field + '["\']?\\s*[:=]\\s*["\']?([^\\s"\',}]+)',
            'im',
          ),
        );
        if (!match) throw new Error('Credentials unavailable');
        configSource[key] = match[1];
      }
    }
    const config = parseKycConfig(configSource),
      client = new BeorgClient(config);
    const timeout = Number(one('--timeout-seconds') ?? 600);
    if (!Number.isInteger(timeout) || timeout < 30 || timeout > 3600)
      throw new Error('Invalid timeout');
    const defaultType = one('--type') ?? 'PASSPORT';
    if (!['PASSPORT', 'PASSPORT_FRGN'].includes(defaultType))
      throw new Error('Invalid document type');
    const mappings = new Map<string, 'PASSPORT' | 'PASSPORT_FRGN'>();
    for (const entry of options.get('--type-map') ?? []) {
      const split = entry.lastIndexOf('='),
        type = entry.slice(split + 1);
      if (split < 1 || !['PASSPORT', 'PASSPORT_FRGN'].includes(type))
        throw new Error('Invalid type mapping');
      mappings.set(entry.slice(0, split), type as 'PASSPORT' | 'PASSPORT_FRGN');
    }
    output = resolve(
      one('--output') ??
        join(
          homedir(),
          '.local/share/flcapital/beorg-checks',
          new Date().toISOString().replaceAll(':', '-') +
            '-' +
            randomUUID().slice(0, 8),
        ),
    );
    for (let parent = output; ; parent = resolve(parent, '..')) {
      if (
        await stat(join(parent, '.git')).then(
          () => true,
          () => false,
        )
      )
        throw new Error('Private reports must be outside Git repositories');
      if (parent === resolve(parent, '..')) break;
    }
    await mkdir(output, { recursive: true, mode: 0o700 });
    const root = one('--directory')
      ? await realpath(one('--directory')!)
      : null;
    const files = root
      ? (await readdir(root)).sort().map((name) => join(root, name))
      : [resolve(one('--file')!)];
    const attempts: CliAttempt[] = [];
    const save = async () => {
      await privateJson(join(output!, 'manifest.json'), {
        startedAt,
        attempts,
      });
      const lines = [
        '# Beorg: фактический прогон CLI',
        '',
        `Запуск: ${startedAt}`,
        '',
        '| Файл | Тип | Результат | HTTP ответы | Примечание |',
        '|---|---|---|---|---|',
      ];
      for (const row of attempts)
        lines.push(
          `| ${row.file.replaceAll('|', ' ')} | ${row.documentType} | ${row.state} | ${row.httpStatuses.map((s) => s ?? 'нет ответа').join(', ')} | ${row.errorCode ?? (row.broken ? 'Beorg пометил документ как бракованный' : 'Отчёт получен')} |`,
        );
      lines.push(
        '',
        'Проверка документов выполнялась в настоящем Beorg API. Полные ответы и распознанные значения находятся только в защищённых JSON-файлах этого запуска. Завершение обработки не означает успешный KYC.',
      );
      await writeFile(join(output!, 'report.md'), lines.join('\n') + '\n', {
        mode: 0o600,
      });
    };
    const startedAt = new Date().toISOString();
    const recorder =
      (attempt: CliAttempt) => async (exchange: BeorgExchange) => {
        attempt.exchanges++;
        attempt.httpStatuses.push(exchange.responseStatus);
        await privateJson(
          join(
            output!,
            attempt.attemptId,
            `${String(attempt.exchanges).padStart(4, '0')}-${exchange.operation}.json`,
          ),
          exchange,
        );
        await save();
      };
    for (const file of files) {
      if (!(await stat(file)).isFile()) continue;
      const resolved = await realpath(file);
      if (root && !resolved.startsWith(root + '/')) continue;
      const bytes = await readFile(resolved);
      if (bytes.length < 10240 || bytes.length > 5 * 1024 * 1024) {
        console.log(
          `${basename(file)}: пропущен, размер вне диапазона 10 КБ–5 МБ`,
        );
        continue;
      }
      const image =
        (bytes[0] === 0xff && bytes[1] === 0xd8) ||
        bytes
          .subarray(0, 8)
          .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) ||
        bytes.subarray(0, 5).toString() === '%PDF-';
      if (!image) {
        console.log(`${basename(file)}: пропущен, нужен JPEG/PNG/PDF`);
        continue;
      }
      const attempt: CliAttempt = {
        attemptId: randomUUID(),
        file: basename(file),
        documentType:
          mappings.get(basename(file)) ??
          (defaultType as 'PASSPORT' | 'PASSPORT_FRGN'),
        sha256: createHash('sha256').update(bytes).digest('hex'),
        state: 'processing',
        providerId: null,
        errorCode: null,
        exchanges: 0,
        httpStatuses: [],
      };
      attempts.push(attempt);
      await mkdir(join(output, attempt.attemptId), { mode: 0o700 });
      await save();
      try {
        attempt.providerId = await client.submit(
          attempt.attemptId,
          { documentType: attempt.documentType, fields: {} },
          bytes,
          recorder(attempt),
        );
      } catch (error) {
        attempt.errorCode =
          error instanceof Error &&
          'code' in error &&
          typeof error.code === 'string'
            ? error.code
            : 'internal_error';
        attempt.state =
          attempt.errorCode === 'kyc_submission_uncertain'
            ? 'uncertain'
            : 'failed';
      }
      await save();
      console.log(
        `${attempt.file}: ${attempt.providerId ? 'принят в обработку' : attempt.errorCode}`,
      );
      await pause(1200);
    }
    const deadline = Date.now() + timeout * 1000;
    while (
      attempts.some((row) => row.state === 'processing') &&
      Date.now() < deadline
    ) {
      await pause(
        Math.min(
          config.pollIntervalSeconds * 1000,
          Math.max(0, deadline - Date.now()),
        ),
      );
      for (const attempt of attempts.filter(
        (row) => row.state === 'processing',
      )) {
        try {
          const result = await client.result(
            attempt.providerId!,
            recorder(attempt),
          );
          if (result !== null) {
            await privateJson(
              join(output, attempt.attemptId, 'result.json'),
              result,
            );
            const report = parseBeorgReport(
              result,
              { documentType: attempt.documentType, fields: {} },
              attempt.providerId!,
            );
            attempt.state = 'completed';
            attempt.recognizedFields = Object.keys(report.fields);
            attempt.checks = report.checks;
            const documents = (
              result as { documents?: Array<{ broken?: boolean }> }
            ).documents;
            attempt.broken = documents?.[0]?.broken === true;
            await privateJson(
              join(output, attempt.attemptId, 'normalized-report.json'),
              report,
            );
            console.log(
              `${attempt.file}: отчёт получен${attempt.broken ? ', документ помечен как бракованный' : ''}`,
            );
          }
        } catch (error) {
          const code =
            error instanceof Error &&
            'code' in error &&
            typeof error.code === 'string'
              ? error.code
              : 'internal_error';
          if (code !== 'kyc_provider_unavailable') {
            attempt.errorCode = code;
            attempt.state = 'failed';
            console.log(`${attempt.file}: ${code}`);
          }
        }
        await save();
        await pause(1200);
      }
    }
    for (const attempt of attempts.filter(
      (row) => row.state === 'processing',
    )) {
      attempt.state = 'failed';
      attempt.errorCode = 'kyc_processing_timeout';
    }
    await save();
    console.log(`Отчёт: ${join(output, 'report.md')}`);
    return attempts.length > 0 &&
      attempts.every((row) => row.state === 'completed')
      ? 0
      : 2;
  } catch {
    console.error(
      'Не удалось выполнить проверку. Проверьте параметры (--help), доступы и доступность каталога отчётов. Секреты и паспортные данные не выводятся.',
    );
    if (output) console.error(`Каталог отчётов: ${output}`);
    return 1;
  }
}
