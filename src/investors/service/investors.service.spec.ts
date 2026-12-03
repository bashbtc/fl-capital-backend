import { createHash, randomUUID } from 'node:crypto';
import { InvestorsService } from './investors.service.js';
import { CustomerEntity } from '../../customers/entity/customer.entity.js';
import { CustomerInvestorTestEntity } from '../entity/customer-investor-test.entity.js';
import { CustomerInvestorDocumentEntity } from '../entity/customer-investor-document.entity.js';
import { CustomerPrivacyService } from '../../customers/service/customer-privacy.service.js';
import { AuditContextFactory } from '../../audit/service/audit-context.factory.js';
import { selectInvestorQuestions } from '../investor-rules.js';
import { INVESTOR_QUESTIONS } from '../investor-template-data.js';
import type { InvestorSnapshot } from '../investors.types.js';

describe('InvestorsService', () => {
  function fixture() {
    const privacy = new CustomerPrivacyService({
        encryptionKeys: ['synthetic-investor-unit-key'],
      }),
      context = new AuditContextFactory().fromUser(
        { userId: 1, sessionUuid: randomUUID() },
        randomUUID(),
      );
    const customer: CustomerEntity = Object.assign(new CustomerEntity(), {
      customerId: 3,
      customerType: 'individual',
      version: 1,
      investorVersion: 1,
      investorIsQualified: false,
      investorQualifiedOn: null,
      investorAssignedBy: null,
      investorAssignedAt: null,
      investorSourceAttemptId: null,
      inn: '123456789012',
      phone: '+79001234567',
      email: 'investor@example.com',
    });
    const snapshot: InvestorSnapshot = {
      version: 1,
      customerId: 3,
      customerVersion: 1,
      personVersion: 1,
      personId: 4,
      identityId: 5,
      fullName: 'Тестовый Иван Иванович',
      inn: customer.inn,
      phone: customer.phone,
      email: customer.email,
      identity: {
        birthDate: '1990-01-01',
        citizenship: 'Россия',
        address: 'Тестовый адрес',
        number: '123456',
        issuedAt: '2010-01-01',
        issuedBy: 'Тестовый орган',
        issuingCountry: 'Россия',
      },
      employeeName: 'Администраторов Админ Админович',
      generatedAt: new Date().toISOString(),
      questions: selectInvestorQuestions(INVESTOR_QUESTIONS, () => 0),
      wasQualified: false,
      qualificationDate: null,
    };
    const row = Object.assign(new CustomerInvestorTestEntity(), {
      customerInvestorTestId: randomUUID(),
      customerId: 3,
      customerPersonId: 4,
      customerIdentityDocumentId: 5,
      attemptNumber: 1,
      state: 'draft',
      version: 1,
      createdBy: 1,
      createdAt: new Date(),
      decisionIsQualified: null,
      qualifiedOn: null,
      decidedBy: null,
      decidedAt: null,
      completionRequestId: null,
      completionRequestHash: null,
    });
    row.encryptedSnapshot = privacy.encrypt(
      snapshot,
      `investor-test:3:${row.customerInvestorTestId}`,
    );
    const doc = Object.assign(new CustomerInvestorDocumentEntity(), {
      customerInvestorDocumentId: randomUUID(),
      customerId: 3,
      customerPersonId: 4,
      customerInvestorTestId: row.customerInvestorTestId,
      kind: 'questionnaire',
      documentNumber: 'INV-3-1',
      templateVersion: 'v1',
      createdAt: new Date(),
      encryptedPayload: '',
      contentSha256: '',
    });
    doc.encryptedPayload = privacy.encrypt(
      { version: 1, html: '<p>private snapshot</p>' },
      `investor-document:3:${doc.customerInvestorDocumentId}`,
    );
    doc.contentSha256 = createHash('sha256')
      .update('<p>private snapshot</p>')
      .digest('hex');
    const manager = {
      create: vi.fn((_type: unknown, input: object) =>
        Object.assign({}, input, {
          createdAt: new Date(),
          updatedAt: new Date(),
        }),
      ),
      save: vi.fn(async (...args: unknown[]) => args.at(-1)),
    };
    const source = {
      manager,
      transaction: vi.fn(async (work: (m: unknown) => unknown) =>
        work(manager),
      ),
    };
    const repository = {
      requireTest: vi.fn(async () => row),
      historicalAuthor: vi.fn(async () => ({
        userId: 1,
        fullName: snapshot.employeeName,
      })),
      documents: vi.fn(async () => []),
      attachments: vi.fn(async () => []),
      creationRequest: vi.fn(async () => null),
      requireDocument: vi.fn(async () => doc),
      availableScans: vi.fn(async () => 0),
      listTests: vi.fn(async () => []),
      assignStatus: vi.fn(async () => {}),
      documentForKind: vi.fn(async () => null),
      reserveId: vi.fn(async () => randomUUID()),
      reserveAttemptNumber: vi.fn(async () => 1),
    };
    const customers = {
      requireCustomer: vi.fn(async () => customer),
      requirePerson: vi.fn(async () => ({ version: 1 })),
      persons: vi.fn(async () => [
        {
          customerPersonId: 4,
          personRole: 'individual',
          version: 1,
          lastName: 'Тестовый',
          firstName: 'Иван',
          middleName: 'Иванович',
        },
      ]),
      currentIdentity: vi.fn(async () => ({
        customerIdentityDocumentId: 5,
        encryptedDetails: privacy.encrypt(snapshot.identity, 'identity:3:4'),
      })),
    };
    const documents = {
        requireFile: vi.fn(async () => ({
          customerPersonId: 4,
          kind: 'other',
          state: 'pending_storage',
          mimeType: 'image/png',
        })),
      },
      audit = { append: vi.fn(async () => {}) };
    const service = new InvestorsService(
      source as never,
      repository as never,
      customers as never,
      documents as never,
      privacy,
      audit as never,
    );
    return {
      service,
      customer,
      row,
      doc,
      snapshot,
      repository,
      customers,
      documents,
      audit,
      manager,
      source,
      context,
    };
  }
  it('returns explicit defaults and maps trusted author/time when assigned', async () => {
    const f = fixture();
    expect(await f.service.summary(3)).toMatchObject({
      isQualified: false,
      assignedBy: null,
      assignedAt: null,
      investorVersion: 1,
      turnover: { amount: '0', calculated: false },
    });
    f.customer.investorAssignedBy = 1;
    f.customer.investorAssignedAt = new Date('2026-12-01T10:20:30Z');
    expect(await f.service.summary(3)).toMatchObject({
      assignedBy: { userId: 1 },
      assignedAt: '2026-12-01T10:20:30.000Z',
    });
  });
  it('changes the Moscow calendar period without resetting persisted qualification or attribution', async () => {
    const f = fixture();
    f.customer.investorIsQualified = true;
    f.customer.investorQualifiedOn = '2026-12-01';
    f.customer.investorAssignedBy = 1;
    f.customer.investorAssignedAt = new Date('2026-12-01T10:20:30Z');
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date('2026-12-31T20:59:59Z'));
      expect((await f.service.summary(3)).turnover.year).toBe(2026);
      vi.setSystemTime(new Date('2026-12-31T21:00:00Z'));
      expect(await f.service.summary(3)).toMatchObject({
        isQualified: true,
        qualifiedOn: '2026-12-01',
        assignedBy: { userId: 1 },
        turnover: {
          year: 2027,
          periodStart: '2027-01-01',
          periodEndExclusive: '2028-01-01',
          amount: '0',
        },
      });
      expect(f.manager.save).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
  it('rejects company mutation before creating snapshots or audit', async () => {
    const f = fixture();
    f.customer.customerType = 'company';
    await expect(
      f.service.create(3, { requestId: randomUUID() }, f.context),
    ).rejects.toMatchObject({ code: 'investor_not_applicable' });
    expect(f.audit.append).not.toHaveBeenCalled();
  });
  it('reports a missing identity as a safe application error', async () => {
    const f = fixture();
    f.customers.currentIdentity.mockResolvedValueOnce(null as never);
    await expect(
      f.service.create(3, { requestId: randomUUID() }, f.context),
    ).rejects.toMatchObject({
      code: 'investor_data_incomplete',
      issues: [{ field: 'identityDocument', code: 'required' }],
    });
  });
  it('reports a missing individual persona without touching persistence', async () => {
    const f = fixture();
    f.customers.persons.mockResolvedValueOnce([]);
    await expect(
      f.service.create(3, { requestId: randomUUID() }, f.context),
    ).rejects.toMatchObject({
      code: 'investor_data_incomplete',
      issues: [{ field: 'person', code: 'required' }],
    });
    expect(f.manager.save).not.toHaveBeenCalled();
  });
  it('rejects invalid dates before opening a transaction', async () => {
    const f = fixture();
    await expect(
      f.service.complete(
        3,
        f.row.customerInvestorTestId,
        {
          attemptVersion: 1,
          investorVersion: 1,
          isQualified: true,
          qualifiedOn: '2025-02-29',
          requestId: randomUUID(),
        },
        f.context,
      ),
    ).rejects.toMatchObject({ code: 'investor_date_invalid' });
    expect(f.source.transaction).not.toHaveBeenCalled();
  });
  it('does not complete a draft without an available scan', async () => {
    const f = fixture();
    await expect(
      f.service.complete(
        3,
        f.row.customerInvestorTestId,
        {
          attemptVersion: 1,
          investorVersion: 1,
          isQualified: false,
          requestId: randomUUID(),
        },
        f.context,
      ),
    ).rejects.toMatchObject({ code: 'investor_scan_required' });
    expect(f.repository.assignStatus).not.toHaveBeenCalled();
  });
  it('rejects a stale attempt without changing the customer', async () => {
    const f = fixture();
    await expect(
      f.service.complete(
        3,
        f.row.customerInvestorTestId,
        {
          attemptVersion: 2,
          investorVersion: 1,
          isQualified: false,
          requestId: randomUUID(),
        },
        f.context,
      ),
    ).rejects.toMatchObject({ code: 'investor_version_conflict' });
    expect(f.manager.save).not.toHaveBeenCalled();
  });
  it('rejects pending storage scans and terminal state attachments', async () => {
    const f = fixture(),
      input = {
        attemptVersion: 1,
        fileId: randomUUID(),
        role: 'package' as const,
      };
    await expect(
      f.service.attach(3, f.row.customerInvestorTestId, input, f.context),
    ).rejects.toMatchObject({ code: 'investor_attachment_invalid' });
    f.row.state = 'completed';
    await expect(
      f.service.attach(3, f.row.customerInvestorTestId, input, f.context),
    ).rejects.toMatchObject({ code: 'investor_state_conflict' });
  });
  it('serves only integrity-checked HTML after a successful audit', async () => {
    const f = fixture();
    expect(
      await f.service.preview(3, f.doc.customerInvestorDocumentId, f.context),
    ).toBe('<p>private snapshot</p>');
    f.audit.append.mockRejectedValueOnce(new Error('audit unavailable'));
    await expect(
      f.service.preview(3, f.doc.customerInvestorDocumentId, f.context),
    ).rejects.toThrow('audit unavailable');
    f.doc.contentSha256 = 'wrong';
    await expect(
      f.service.preview(3, f.doc.customerInvestorDocumentId, f.context),
    ).rejects.toThrow('integrity');
  });
  it('returns metadata without decrypted identity values and identifies stale customer revisions', async () => {
    const f = fixture();
    f.customer.version = 2;
    const result = await f.service.detail(3, f.row.customerInvestorTestId);
    expect(result.customerDataChanged).toBe(true);
    expect(result).not.toHaveProperty('encryptedSnapshot');
    expect(JSON.stringify(result)).not.toContain('123456');
  });
  it('rejects malformed paging cursors', async () => {
    const f = fixture();
    for (const cursor of [
      'bad',
      Buffer.from(
        JSON.stringify({ at: '2026-02-31T00:00:00.000Z', id: randomUUID() }),
      ).toString('base64url'),
      Buffer.from(JSON.stringify({ at: 'wrong', id: randomUUID() })).toString(
        'base64url',
      ),
    ])
      await expect(
        f.service.list(3, { limit: 10, cursor }),
      ).rejects.toMatchObject({ code: 'investor_cursor_invalid' });
  });
  it('cancels and retries cancellation without changing investor status', async () => {
    const f = fixture();
    expect(
      (await f.service.cancel(3, f.row.customerInvestorTestId, 1, f.context))
        .state,
    ).toBe('cancelled');
    await f.service.cancel(3, f.row.customerInvestorTestId, 1, f.context);
    expect(f.audit.append).toHaveBeenCalledTimes(1);
    expect(f.repository.assignStatus).not.toHaveBeenCalled();
  });
  it('uses the existing artifact on repeated generation', async () => {
    const f = fixture();
    f.repository.documentForKind.mockResolvedValueOnce(f.doc as never);
    const result = await f.service.generate(
      3,
      f.row.customerInvestorTestId,
      { kind: 'questionnaire' },
      f.context,
    );
    expect(result.documentId).toBe(f.doc.customerInvestorDocumentId);
    expect(f.manager.save).not.toHaveBeenCalled();
  });
});
