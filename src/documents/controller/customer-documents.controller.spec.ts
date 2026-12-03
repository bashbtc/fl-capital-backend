import { randomUUID } from 'node:crypto';
import { CustomerDocumentsController } from './customer-documents.controller.js';
import { AuditContextFactory } from '../../audit/service/audit-context.factory.js';
import type { AuthPrincipal } from '../../auth/auth.types.js';

describe('CustomerDocumentsController', () => {
  const user: AuthPrincipal = {
      userId: 1,
      email: 'admin@example.com',
      role: { roleId: 1, code: 'administrator', name: 'Admin' },
      sessionUuid: randomUUID(),
      authenticationMethods: ['pwd', 'mfa'],
      mfaEnrollmentRequired: false,
    },
    request = { id: 'document-controller-test' };
  function fixture() {
    const documents = {
      upload: vi.fn(async () => ({ id: 1 })),
      finalizeForUser: vi.fn(async () => ({ id: 1 })),
      download: vi.fn(async () => ({
        bytes: Buffer.from('original'),
        name: 'оригинал.zip',
        mime: 'application/zip',
      })),
      generateConsent: vi.fn(async () => ({ id: 1 })),
      consentPreview: vi.fn(async () => '<p>snapshot</p>'),
      attachSigned: vi.fn(async () => ({ id: 1 })),
    };
    const customer = {
      get: vi.fn(async () => ({
        documents: [{ id: 1 }],
        consents: [{ id: 2 }],
      })),
    };
    return {
      documents,
      controller: new CustomerDocumentsController(
        documents as never,
        customer as never,
        new AuditContextFactory(),
      ),
    };
  }
  it('delivers original bytes only from the audited service and uses attachment headers', async () => {
    const f = fixture(),
      response = { setHeader: vi.fn() };
    const stream = await f.controller.download(
      12,
      randomUUID(),
      user,
      request as never,
      response as never,
    );
    const chunks: Buffer[] = [];
    for await (const chunk of stream.getStream())
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    expect(Buffer.concat(chunks)).toEqual(Buffer.from('original'));
    expect(stream.getHeaders().disposition).toContain(
      'attachment; filename*=UTF-8',
    );
    expect(response.setHeader).toHaveBeenCalledWith(
      'X-Content-Type-Options',
      'nosniff',
    );
  });
  it('passes uploads, storage retries, snapshots and signed attachments with trusted context', async () => {
    const f = fixture(),
      fileId = randomUUID(),
      consentId = randomUUID(),
      file = { buffer: Buffer.from('x'), originalname: 'file.png', size: 1 };
    await f.controller.upload(
      12,
      { kind: 'other' },
      file,
      user,
      request as never,
    );
    expect(f.documents.upload).toHaveBeenCalledWith(
      12,
      { kind: 'other' },
      file,
      expect.objectContaining({ userId: 1, requestId: request.id }),
      user,
    );
    await f.controller.finalize(12, fileId, user, request as never);
    await f.controller.consent(
      12,
      { representativeId: 3 },
      user,
      request as never,
    );
    await f.controller.attach(
      12,
      consentId,
      { fileId },
      user,
      request as never,
    );
    const response = { type: vi.fn() };
    expect(
      await f.controller.preview(
        12,
        consentId,
        user,
        request as never,
        response as never,
      ),
    ).toBe('<p>snapshot</p>');
    expect(response.type).toHaveBeenCalledWith('text/html');
    expect(await f.controller.list(12)).toEqual([{ id: 1 }]);
    expect(await f.controller.consents(12)).toEqual([{ id: 2 }]);
  });
  it('has explicit policies on every file and consent route', () => {
    for (const name of Object.getOwnPropertyNames(
      CustomerDocumentsController.prototype,
    ).filter((name) => name !== 'constructor'))
      expect(
        Reflect.getMetadata(
          'authorization:can',
          Reflect.get(CustomerDocumentsController.prototype, name) as object,
        ),
      ).toBeDefined();
  });
});
