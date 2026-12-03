import { readdir, readFile } from 'node:fs/promises';
import { extname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import {
  APPLICATION_ENVIRONMENT_KEYS,
  COMPOSE_ENVIRONMENT_KEYS,
  TELEMETRY_ENVIRONMENT_KEYS,
} from '../src/config/configuration.keys.js';

const RAW_ENVIRONMENT_BOUNDARIES = new Set([
  'src/kyc/kyc.config.ts',
  'src/company-checks/company-checks.config.ts',
  'src/auth/auth.config.ts',
  'src/customers/customers.config.ts',
  'src/documents/documents.config.ts',
  'src/config/app.config.ts',
  'src/database/data-source.ts',
  'src/database/database.config.ts',
  'src/geoip/geoip.config.ts',
  'src/instrumentation.ts',
  'src/sessions/sessions.config.ts',
]);

export interface ConfigurationViolation {
  file: string;
  line: number;
  column: number;
  message: string;
}

export function findRawEnvironmentViolations(
  sourceText: string,
  fileName: string,
): ConfigurationViolation[] {
  if (RAW_ENVIRONMENT_BOUNDARIES.has(fileName)) {
    return [];
  }
  const source = ts.createSourceFile(
    fileName,
    sourceText,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS,
  );
  const violations: ConfigurationViolation[] = [];
  const visit = (node: ts.Node): void => {
    if (
      ts.isPropertyAccessExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === 'process' &&
      node.name.text === 'env'
    ) {
      const position = source.getLineAndCharacterOfPosition(node.getStart());
      violations.push({
        file: fileName,
        line: position.line + 1,
        column: position.character + 1,
        message:
          'Raw process.env access is restricted to configuration boundaries',
      });
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return violations;
}

export function documentedEnvironmentKeys(source: string): string[] {
  return source
    .split(/\r?\n/)
    .map((line) => /^([A-Z][A-Z0-9_]*)=/.exec(line)?.[1])
    .filter((key): key is string => key !== undefined);
}

export function environmentDocumentationViolations(
  documentedKeys: readonly string[],
): string[] {
  const owned = [
    ...APPLICATION_ENVIRONMENT_KEYS,
    ...TELEMETRY_ENVIRONMENT_KEYS,
    ...COMPOSE_ENVIRONMENT_KEYS,
  ];
  const ownedKeys = new Set<string>(owned);
  const documented = new Set(documentedKeys);
  const duplicates = owned.filter((key, index) => owned.indexOf(key) !== index);
  return [
    ...duplicates.map((key) => `${key} has multiple configuration owners`),
    ...owned
      .filter((key) => !documented.has(key))
      .map((key) => `${key} is owned but missing from .env.example`),
    ...documentedKeys
      .filter((key) => !ownedKeys.has(key))
      .map((key) => `${key} is documented but has no configuration owner`),
  ];
}

async function sourceFiles(directory: string): Promise<string[]> {
  const files: string[] = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      if (path.split(sep).slice(-2).join('/') === 'database/migrations') {
        continue;
      }
      files.push(...(await sourceFiles(path)));
    } else if (
      entry.isFile() &&
      extname(entry.name) === '.ts' &&
      !entry.name.endsWith('.spec.ts')
    ) {
      files.push(path);
    }
  }
  return files;
}

export async function checkConfigurationBoundaries(
  root = process.cwd(),
): Promise<string[]> {
  const violations: string[] = [];
  for (const path of await sourceFiles(resolve(root, 'src'))) {
    const file = relative(root, path);
    for (const violation of findRawEnvironmentViolations(
      await readFile(path, 'utf8'),
      file,
    )) {
      violations.push(
        `${violation.file}:${violation.line}:${violation.column} ${violation.message}`,
      );
    }
  }
  const example = await readFile(resolve(root, '.env.example'), 'utf8');
  violations.push(
    ...environmentDocumentationViolations(documentedEnvironmentKeys(example)),
  );
  return violations;
}

const invokedPath = process.argv[1] ? resolve(process.argv[1]) : '';
if (invokedPath === fileURLToPath(import.meta.url)) {
  const violations = await checkConfigurationBoundaries();
  if (violations.length > 0) {
    console.error(violations.join('\n'));
    process.exitCode = 1;
  } else {
    console.log('Configuration boundary check passed.');
  }
}
