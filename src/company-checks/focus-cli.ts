import { lstat, readFile, mkdir, realpath, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { parseArgs } from 'node:util';
import { setTimeout } from 'node:timers/promises';
import type { EnvironmentSource } from '../config/configuration.types.js';
import { parseCompanyChecksConfig } from './company-checks.config.js';
import { interpretFocus } from './company-checks.rules.js';
import {
  FOCUS_METHODS,
  FOCUS_POLICY,
  type FocusMethod,
  type FocusReportSections,
} from './company-checks.types.js';
import { FocusClient } from './provider/focus.client.js';

const usage =
  'npm run focus:check -- --inn INN [--ogrn OGRN] [--credentials-file FILE] [--output DIR] | --capabilities';
const asObject = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

async function privateJson(path: string, value: unknown): Promise<void> {
  await writeFile(path, JSON.stringify(value, null, 2) + '\n', {
    mode: 0o600,
    flag: 'wx',
  });
}

async function canonical(path: string): Promise<string> {
  try {
    return await realpath(path);
  } catch (cause) {
    if (
      !(cause instanceof Error) ||
      !('code' in cause) ||
      cause.code !== 'ENOENT' ||
      dirname(path) === path
    )
      throw cause;
    return join(await canonical(dirname(path)), basename(path));
  }
}

async function outsideGit(path: string): Promise<string> {
  const result = await canonical(resolve(path));
  for (let parent = result; ; parent = dirname(parent)) {
    const tracked = await lstat(join(parent, '.git')).then(
      () => true,
      (cause: unknown) => {
        if (
          cause instanceof Error &&
          'code' in cause &&
          cause.code === 'ENOENT'
        )
          return false;
        throw cause;
      },
    );
    if (tracked)
      throw new Error('Private reports must be outside Git repositories');
    if (parent === dirname(parent)) return result;
  }
}

export async function runFocusCli(
  args: string[],
  environment: EnvironmentSource,
): Promise<number> {
  let options: ReturnType<typeof readArguments>;
  try {
    options = readArguments(args);
  } catch {
    console.error('Некорректные аргументы. ' + usage);
    return 2;
  }
  if (options.help) {
    console.log(usage);
    return 0;
  }
  const { inn, ogrn, capabilities } = options;
  if (
    (capabilities && (inn || ogrn)) ||
    (!capabilities && !/^(?:\d{10}|\d{12})$/u.test(inn ?? '')) ||
    (ogrn && (inn?.length !== 10 || !/^\d{13}$/u.test(ogrn)))
  ) {
    console.error(
      'Укажите ИНН юрлица или ИП либо режим --capabilities. ОГРН допустим только для юрлица.',
    );
    return 2;
  }
  try {
    const input: Record<string, unknown> = {
      ...environment,
      FOCUS_ENABLED: true,
    };
    if (options['credentials-file']) {
      const file = await readFile(resolve(options['credentials-file']), 'utf8');
      const entry = /^\s*(?:FOCUS_API_KEY|key)\s*[:=]\s*([^\s]+)\s*$/imu.exec(
        file,
      );
      input.FOCUS_API_KEY =
        entry?.[1] ?? (/^\s*[!-~]+\s*$/u.test(file) ? file.trim() : undefined);
    }
    const client = new FocusClient(parseCompanyChecksConfig(input));
    const directory = join(
      await outsideGit(
        options.output ??
          join(homedir(), '.local/share/flcapital/focus-checks'),
      ),
      new Date().toISOString().replaceAll(':', '-') +
        '-' +
        randomUUID().slice(0, 8),
    );
    await mkdir(directory, { recursive: true, mode: 0o700 });
    const exchanges: {
      method: FocusMethod | 'stat';
      status: number | null;
      failure: string | null;
    }[] = [];
    async function request(
      method: FocusMethod | 'stat',
      subject?: { ogrn: string } | { inn: string },
    ) {
      if (exchanges.length) await setTimeout(FOCUS_POLICY.minimumIntervalMs);
      const { json, ...envelope } = await client.request(method, subject);
      exchanges.push({
        method,
        status: envelope.status,
        failure: envelope.failure,
      });
      await privateJson(join(directory, method + '.json'), envelope);
      return { json, ...envelope };
    }
    async function done(code: number, sections?: FocusReportSections) {
      await privateJson(join(directory, 'manifest.json'), {
        exchanges,
        sections,
      });
      console.log(
        JSON.stringify({
          outcome: code === 0 ? 'completed' : 'incomplete',
          exchanges,
          directory,
        }),
      );
      return code;
    }
    if (capabilities) {
      const exchange = await request('stat');
      return done(exchange.failure ? 1 : 0);
    }
    const first = await request('req', ogrn ? { ogrn } : { inn: inn! });
    if (first.failure) return done(1);
    const rows: unknown[] = Array.isArray(first.json) ? first.json : [];
    const row = rows.length === 1 ? asObject(rows[0]) : {};
    const subjectOgrn = row.ogrn;
    if (
      row.inn !== inn ||
      typeof subjectOgrn !== 'string' ||
      (ogrn && ogrn !== subjectOgrn)
    ) {
      exchanges[0]!.failure = rows.length
        ? 'subject_mismatch'
        : 'subject_not_found';
      return done(1);
    }
    if (inn?.length === 12) {
      if (
        !/^\d{15}$/u.test(subjectOgrn) ||
        !Object.keys(asObject(row.IP)).length
      ) {
        exchanges[0]!.failure = 'subject_mismatch';
        return done(1);
      }
      return done(0);
    }
    if (!/^\d{13}$/u.test(subjectOgrn)) {
      exchanges[0]!.failure = 'subject_mismatch';
      return done(1);
    }
    const snapshot = {
      inn: inn!,
      ogrn: subjectOgrn,
      companyName: '',
      shortName: null,
      kpp: null,
      legalAddress: null,
    };
    const initial = interpretFocus('req', rows, snapshot);
    if (!initial.section) {
      exchanges[0]!.failure = initial.failure;
      return done(1);
    }
    const sections: FocusReportSections = { req: initial.section };
    for (const method of FOCUS_METHODS.slice(1)) {
      const result = await request(method, { ogrn: subjectOgrn });
      if (result.failure) continue;
      const parsed = interpretFocus(method, result.json, snapshot);
      if (parsed.section) sections[method] = parsed.section;
      else exchanges.at(-1)!.failure = parsed.failure;
    }
    return done(exchanges.some((entry) => !!entry.failure) ? 1 : 0, sections);
  } catch {
    // Do not show the key, environment, outgoing URL or provider body.
    console.error(
      'Не удалось выполнить focus:check. Проверьте ключ, права доступа и каталог отчёта.',
    );
    return 1;
  }
}

function readArguments(args: string[]) {
  return parseArgs({
    args,
    options: {
      inn: { type: 'string' },
      ogrn: { type: 'string' },
      output: { type: 'string' },
      'credentials-file': { type: 'string' },
      capabilities: { type: 'boolean' },
      help: { type: 'boolean' },
    },
  }).values;
}
