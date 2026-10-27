import { readdir, readFile } from 'node:fs/promises';
import { extname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

export interface SoftDeletionViolation {
  file: string;
  line: number;
  column: number;
  message: string;
}

export function findSoftDeletionViolations(
  sourceText: string,
  fileName: string,
): SoftDeletionViolation[] {
  const source = ts.createSourceFile(
    fileName,
    sourceText,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS,
  );
  const violations: SoftDeletionViolation[] = [];

  const report = (node: ts.Node, message: string): void => {
    const position = source.getLineAndCharacterOfPosition(
      node.getStart(source),
    );
    violations.push({
      file: fileName,
      line: position.line + 1,
      column: position.character + 1,
      message,
    });
  };

  const visit = (node: ts.Node): void => {
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      ['delete', 'remove'].includes(node.expression.name.text)
    ) {
      report(
        node.expression.name,
        `Runtime persistence must not call .${node.expression.name.text}(); use a guarded soft-deletion operation`,
      );
    }

    if (
      (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) &&
      /\bDELETE\s+FROM\b/i.test(node.text)
    ) {
      report(node, 'Runtime SQL must not physically delete application rows');
    }
    if (
      (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) &&
      /\bON\s+DELETE\s+CASCADE\b/i.test(node.text)
    ) {
      report(
        node,
        'Application foreign keys must not cascade physical deletion',
      );
    }

    if (ts.isPropertyAssignment(node)) {
      const name = propertyName(node.name);
      const value = literalValue(node.initializer);
      if (
        name === 'onDelete' &&
        typeof value === 'string' &&
        value.toUpperCase() === 'CASCADE'
      ) {
        report(node, 'Entity relations must use NO ACTION or RESTRICT');
      }
      if (name === 'orphanedRowAction' && value === 'delete') {
        report(node, 'ORM orphan deletion is forbidden for application rows');
      }
      if (
        name === 'cascade' &&
        (value === true ||
          (ts.isArrayLiteralExpression(node.initializer) &&
            node.initializer.elements.some(
              (element) => literalValue(element) === 'remove',
            )))
      ) {
        report(node, 'ORM remove cascades are forbidden for application rows');
      }
    }

    ts.forEachChild(node, visit);
  };

  visit(source);
  return violations;
}

async function sourceFiles(directory: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      if (path.split(sep).slice(-2).join('/') === 'database/migrations') {
        continue;
      }
      files.push(...(await sourceFiles(path)));
    } else if (entry.isFile() && extname(entry.name) === '.ts') {
      files.push(path);
    }
  }
  return files;
}

export async function checkSoftDeletionBoundaries(
  root = resolve(process.cwd(), 'src'),
): Promise<SoftDeletionViolation[]> {
  const violations: SoftDeletionViolation[] = [];
  for (const path of await sourceFiles(root)) {
    const file = relative(process.cwd(), path);
    violations.push(
      ...findSoftDeletionViolations(await readFile(path, 'utf8'), file),
    );
  }
  return violations;
}

function propertyName(name: ts.PropertyName): string | undefined {
  return ts.isIdentifier(name) || ts.isStringLiteral(name)
    ? name.text
    : undefined;
}

function literalValue(node: ts.Expression): string | boolean | undefined {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
    return node.text;
  }
  if (node.kind === ts.SyntaxKind.TrueKeyword) {
    return true;
  }
  if (node.kind === ts.SyntaxKind.FalseKeyword) {
    return false;
  }
  return undefined;
}

const invokedPath = process.argv[1] ? resolve(process.argv[1]) : '';
if (invokedPath === fileURLToPath(import.meta.url)) {
  const violations = await checkSoftDeletionBoundaries();
  if (violations.length > 0) {
    for (const violation of violations) {
      process.stderr.write(
        `${violation.file}:${violation.line}:${violation.column} ${violation.message}\n`,
      );
    }
    process.exitCode = 1;
  } else {
    process.stdout.write('Soft-deletion architecture check passed.\n');
  }
}
