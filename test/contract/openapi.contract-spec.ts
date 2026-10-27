import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

interface OpenApiOperation {
  description?: string;
  operationId?: string;
  requestBody?: unknown;
  responses?: Record<string, unknown>;
  security?: Array<Record<string, unknown>>;
  summary?: string;
  tags?: string[];
}

interface OpenApiDocument {
  openapi?: string;
  info?: { title?: string; version?: string };
  paths?: Record<string, Record<string, OpenApiOperation>>;
  components?: {
    schemas?: Record<string, unknown>;
    securitySchemes?: Record<
      string,
      { type?: string; in?: string; name?: string; scheme?: string }
    >;
  };
}

describe('committed OpenAPI contract', () => {
  let document: OpenApiDocument;

  beforeAll(async () => {
    document = JSON.parse(
      await readFile(resolve(process.cwd(), 'openapi.json'), 'utf8'),
    ) as OpenApiDocument;
  });

  it('publishes the complete unprefixed API surface', () => {
    expect(document.openapi).toBe('3.0.0');
    expect(document.info).toMatchObject({
      title: 'API бэкенда FL Capital',
      version: '1.0.0',
    });
    expect(operationInventory(document)).toEqual(
      [
        'GET /',
        'GET /health/ready',
        'POST /auth/sign-in',
        'POST /auth/refresh',
        'POST /auth/sign-out',
        'POST /auth/sign-out-all',
        'GET /auth/me',
        'POST /auth/password/complete',
        'POST /auth/password/change',
        'POST /auth/mfa/enroll',
        'POST /auth/mfa/confirm',
        'GET /sessions',
        'GET /sessions/{sessionUuid}/activity',
        'DELETE /sessions/{sessionUuid}',
        'POST /users',
        'POST /users/{userId}/reset-password',
        'POST /users/{userId}/reset-mfa',
      ].sort(),
    );
  });

  it('defines only the fixed access and refresh cookie schemes', () => {
    expect(document.components?.securitySchemes).toEqual({
      accessCookie: {
        type: 'apiKey',
        in: 'cookie',
        name: 'flcapital_access',
      },
      refreshCookie: {
        type: 'apiKey',
        in: 'cookie',
        name: 'flcapital_refresh',
      },
    });
    expect(document.components?.securitySchemes?.bearer).toBeUndefined();
  });

  it('applies cookie authentication to the correct operations', () => {
    expect(
      operation(document, '/auth/sign-in', 'post').security,
    ).toBeUndefined();
    expect(
      operation(document, '/auth/password/complete', 'post').security,
    ).toBeUndefined();
    expect(
      operation(document, '/auth/sign-out', 'post').security,
    ).toBeUndefined();
    expect(operation(document, '/auth/refresh', 'post').security).toEqual([
      { refreshCookie: [] },
    ]);

    for (const [path, method] of [
      ['/auth/sign-out-all', 'post'],
      ['/auth/me', 'get'],
      ['/auth/password/change', 'post'],
      ['/auth/mfa/enroll', 'post'],
      ['/auth/mfa/confirm', 'post'],
      ['/sessions', 'get'],
      ['/sessions/{sessionUuid}/activity', 'get'],
      ['/sessions/{sessionUuid}', 'delete'],
      ['/users', 'post'],
      ['/users/{userId}/reset-password', 'post'],
      ['/users/{userId}/reset-mfa', 'post'],
    ] as const) {
      expect(operation(document, path, method).security).toEqual([
        { accessCookie: [] },
      ]);
    }

    expect(operation(document, '/users', 'post').description).toContain(
      'роль администратора',
    );
  });

  it('has stable unique operations with tags, summaries, and responses', () => {
    const operations = allOperations(document);
    const operationIds = operations.map((value) => value.operationId);

    expect(operationIds.every(Boolean)).toBe(true);
    expect(new Set(operationIds).size).toBe(operationIds.length);

    for (const value of operations) {
      expect(value.tags?.length).toBeGreaterThan(0);
      expect(value.summary).toEqual(expect.any(String));
      expect(Object.keys(value.responses ?? {}).length).toBeGreaterThan(0);
    }
  });

  it('keeps human-facing summaries and descriptions in Russian', () => {
    const values = documentationText(document);

    expect(values.length).toBeGreaterThan(0);
    for (const value of values) {
      expect(value).toMatch(/[А-Яа-яЁё]/);
    }
  });

  it('publishes typed request and response schemas without an empty Object model', () => {
    expect(Object.keys(document.components?.schemas ?? {})).not.toContain(
      'Object',
    );
    expect(
      operation(document, '/auth/sign-in', 'post').requestBody,
    ).toBeDefined();
    expect(
      operation(document, '/auth/password/change', 'post').requestBody,
    ).toBeDefined();
    expect(
      operation(document, '/auth/mfa/confirm', 'post').requestBody,
    ).toBeDefined();
    expect(operation(document, '/users', 'post').requestBody).toBeDefined();
  });
});

function operationInventory(document: OpenApiDocument): string[] {
  return Object.entries(document.paths ?? {})
    .flatMap(([path, pathItem]) =>
      Object.keys(pathItem).map((method) => `${method.toUpperCase()} ${path}`),
    )
    .sort();
}

function allOperations(document: OpenApiDocument): OpenApiOperation[] {
  return Object.values(document.paths ?? {}).flatMap((path) =>
    Object.values(path),
  );
}

function operation(
  document: OpenApiDocument,
  path: string,
  method: string,
): OpenApiOperation {
  const value = document.paths?.[path]?.[method];

  if (!value) {
    throw new Error(
      `Missing OpenAPI operation: ${method.toUpperCase()} ${path}`,
    );
  }

  return value;
}

function documentationText(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.flatMap(documentationText);
  }
  if (value === null || typeof value !== 'object') {
    return [];
  }

  return Object.entries(value).flatMap(([key, nested]) =>
    (key === 'summary' || key === 'description') && typeof nested === 'string'
      ? [nested]
      : documentationText(nested),
  );
}
