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
        'GET /customers',
        'GET /customers/configuration',
        'GET /customers/{customerId}/kyc',
        'GET /customers/{customerId}/kyc/{checkId}/responses',
        'POST /customers/{customerId}/kyc',
        'POST /customers/{customerId}/kyc/{checkId}/reveal',
        'POST /customers/{customerId}/kyc/{checkId}/resolve',
        'POST /customers/{customerId}/kyc/{checkId}/responses/{exchangeId}/reveal',
        'GET /customers/{id}',
        'GET /customers/{id}/activity',
        'GET /customers/{id}/investor',
        'GET /customers/{id}/investor/tests',
        'POST /customers/{id}/investor/tests',
        'GET /customers/{id}/investor/tests/{attemptId}',
        'POST /customers/{id}/investor/tests/{attemptId}/documents',
        'POST /customers/{id}/investor/documents/{documentId}/preview',
        'POST /customers/{id}/investor/tests/{attemptId}/attachments',
        'DELETE /customers/{id}/investor/tests/{attemptId}/attachments/{attachmentId}',
        'POST /customers/{id}/investor/tests/{attemptId}/complete',
        'POST /customers/{id}/investor/tests/{attemptId}/cancel',
        'PATCH /customers/{id}/investor/qualification',

        'GET /customers/{id}/bank-accounts',
        'GET /customers/{id}/consents',
        'GET /customers/{id}/documents',
        'GET /customers/{id}/notes',
        'GET /customers/{customerId}/company-checks',
        'POST /customers/{customerId}/company-checks',
        'GET /customers/{customerId}/company-checks/{checkId}',
        'POST /customers/{customerId}/company-checks/{checkId}/reveal',
        'GET /customers/{customerId}/company-checks/{checkId}/requests',
        'POST /customers/{customerId}/company-checks/{checkId}/requests/{requestId}/reveal',
        'GET /customers/{id}/ownership',
        'GET /customers/{id}/ownership/history',
        'POST /customers/{id}/ownership/revisions/{revision}/reveal',
        'POST /customers/{id}/ownership/evidence/reveal',
        'PUT /customers/{id}/ownership',
        'GET /customers/{id}/persons/{personId}/identity-document',
        'GET /customers/{id}/questionnaire',
        'GET /customers/{id}/readiness',
        'GET /customers/{id}/representatives',
        'GET /customers/{id}/reviews',
        'GET /customers/{id}/wallets',
        'PATCH /customers/{id}',
        'PATCH /customers/{id}/bank-accounts/{accountId}',
        'PATCH /customers/{id}/representatives/{personId}',
        'POST /customers',
        'POST /customers/{id}/bank-accounts',
        'POST /customers/{id}/consents',
        'POST /customers/{id}/consents/{consentId}/preview',
        'POST /customers/{id}/consents/{consentId}/signed-file',
        'POST /customers/{id}/documents',
        'POST /customers/{id}/documents/{fileId}/finalize',
        'POST /customers/{id}/documents/{fileId}/download',
        'POST /customers/{id}/notes',
        'POST /customers/{id}/persons/{personId}/identity-document/reveal',
        'POST /customers/{id}/representatives',
        'POST /customers/{id}/reviews',
        'POST /customers/{id}/wallets',
        'DELETE /customers/{id}/wallets/{walletId}',
        'POST /customers/{id}/activity/{eventId}/reveal',
        'PUT /customers/{id}/persons/{personId}/identity-document',
        'PUT /customers/{id}/questionnaire',
        'GET /',
        'GET /health/ready',
        'POST /auth/sign-in',
        'POST /auth/refresh',
        'POST /auth/sign-out',
        'POST /auth/sign-out-all',
        'GET /auth/me',
        'POST /auth/impersonation',
        'DELETE /auth/impersonation',
        'POST /auth/password/complete',
        'POST /auth/password/change',
        'POST /auth/mfa/enroll',
        'POST /auth/mfa/confirm',
        'GET /sessions',
        'GET /sessions/{sessionUuid}/activity',
        'DELETE /sessions/{sessionUuid}',
        'DELETE /users/{userId}/sessions/{sessionUuid}',
        'POST /users',
        'GET /users',
        'GET /users/{userId}',
        'PATCH /users/{userId}',
        'GET /users/{userId}/activity',
        'GET /users/{userId}/sessions',
        'GET /users/{userId}/sessions/{sessionUuid}/activity',
        'POST /users/{userId}/block',
        'POST /users/{userId}/unblock',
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
      ['/users', 'get'],
      ['/users/{userId}', 'get'],
      ['/users/{userId}', 'patch'],
      ['/users/{userId}/activity', 'get'],
      ['/users/{userId}/sessions', 'get'],
      ['/users/{userId}/sessions/{sessionUuid}/activity', 'get'],
      ['/users/{userId}/sessions/{sessionUuid}', 'delete'],
      ['/users/{userId}/block', 'post'],
      ['/users/{userId}/unblock', 'post'],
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

  it('requires all three names in create and update contracts', () => {
    for (const name of ['CreateUserDto', 'UpdateUserDto']) {
      const schema = document.components!.schemas![name] as {
        required: string[];
      };
      expect(schema.required).toEqual(
        expect.arrayContaining([
          'firstName',
          'middleName',
          'lastName',
          'email',
          'roleCode',
        ]),
      );
    }
  });

  it('publishes integer backend IDs and restricts one-time secrets to provisioning/reset responses', () => {
    const schemas = document.components!.schemas!;
    for (const name of [
      'UserAdministrationResponseDto',
      'PasswordResetResponseDto',
    ]) {
      const schema = schemas[name] as {
        properties: Record<string, { type: string }>;
      };
      expect(schema.properties.userId?.type).toBe('integer');
    }
    for (const name of [
      'UserAdministrationResponseDto',
      'UserSessionResponseDto',
      'UserActivityResponseDto',
    ]) {
      const schema = schemas[name] as { properties: Record<string, unknown> };
      for (const field of [
        'temporaryPassword',
        'passwordHash',
        'secret',
        'pendingSecret',
        'accessToken',
        'refreshToken',
        'familyKey',
      ])
        expect(schema.properties).not.toHaveProperty(field);
    }
    for (const name of [
      'UserProvisioningResponseDto',
      'PasswordResetResponseDto',
    ])
      expect(
        (schemas[name] as { properties: object }).properties,
      ).toHaveProperty('temporaryPassword');
  });

  it('documents activity attribution and nullable session revoke reasons', () => {
    const activity = document.components!.schemas!.UserActivityResponseDto as {
      required: string[];
      properties: Record<string, { enum?: unknown[]; nullable?: boolean }>;
    };
    expect(activity.required).toEqual(
      expect.arrayContaining([
        'source',
        'subjectUserId',
        'actorUserId',
        'actorKind',
        'actorId',
        'effectiveUserId',
        'payloadVersion',
        'resourceType',
        'resourceId',
        'actorSessionUuid',
        'impersonationSessionUuid',
        'reason',
      ]),
    );
    expect(activity.properties.source?.enum).toEqual(['audit', 'session']);
    expect(activity.properties.reason?.nullable).toBe(true);
    const session = document.components!.schemas!.UserSessionResponseDto as {
      properties: Record<string, { enum: unknown[] }>;
    };
    expect(session.properties.revokeReason?.enum).toContain(null);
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
