import { CustomersController } from './customers.controller.js';
import { AuditContextFactory } from '../../audit/service/audit-context.factory.js';
import { randomUUID } from 'node:crypto';
import type { AuthPrincipal } from '../../auth/auth.types.js';

describe('CustomersController', () => {
  const user: AuthPrincipal = {
    userId: 1,
    email: 'admin@example.com',
    role: { roleId: 1, code: 'administrator', name: 'Admin' },
    sessionUuid: randomUUID(),
    authenticationMethods: ['pwd', 'mfa'],
    mfaEnrollmentRequired: false,
  };
  const body = { version: 1 },
    query = { limit: 25 };
  const mutations = [
    ['create', 'create', [body], [body]],
    ['update', 'update', [12, body], [12, body]],
    ['addRepresentative', 'addRepresentative', [12, body], [12, body]],
    [
      'updateRepresentative',
      'updateRepresentative',
      [12, 3, body],
      [12, 3, body],
    ],
    ['addBankAccount', 'bankAccount', [12, body], [12, body]],
    [
      'updateBankAccount',
      'bankAccount',
      [12, 5, body],
      [12, body, 'context', 5],
    ],
    ['saveQuestionnaire', 'questionnaire', [12, body], [12, body]],
    ['addNote', 'addNote', [12, { text: 'Private' }], [12, 'Private']],
    ['saveIdentity', 'updateIdentity', [12, 3, body], [12, 3, body]],
    ['reveal', 'reveal', [12, 3], [12, 3]],
    ['review', 'review', [12, body], [12, body]],
    ['addWallet', 'addWallet', [12, body], [12, body]],
    ['deleteWallet', 'deleteWallet', [12, 7, { version: 1 }], [12, 7, 1]],
  ] as const;
  it.each(mutations)(
    'derives trusted actor context for %s instead of accepting it from request data',
    async (method, operation, args, expected) => {
      const callback = vi.fn(async () => ({ ok: true })),
        controller = new CustomersController(
          { [operation]: callback } as never,
          new AuditContextFactory(),
          {} as never,
        );
      const handler = Reflect.get(controller, method) as (
        ...args: unknown[]
      ) => Promise<unknown>;
      await handler.apply(controller, [
        ...args,
        user,
        { id: 'customer-controller-test' },
      ]);
      const context = expect.objectContaining({
        actorKind: 'user',
        userId: 1,
        effectiveUserId: 1,
        requestId: 'customer-controller-test',
      });
      const expectedArgs: unknown[] = Array.from<unknown>(expected).map(
        (value) => (value === 'context' ? context : value),
      );
      if (!expected.includes('context' as never)) expectedArgs.push(context);
      expect(callback).toHaveBeenCalledWith(...expectedArgs);
    },
  );
  it('keeps reads explicit and returns only the requested child collection', async () => {
    const result = {
      persons: [{ id: 3 }],
      bankAccounts: [{ id: 5 }],
      questionnaire: { id: 1 },
      reviews: [{ id: 6 }],
      wallets: [{ id: 7 }],
    };
    const service = {
      list: vi.fn(async () => result),
      configuration: vi.fn(async () => result),
      get: vi.fn(async () => result),
      notes: vi.fn(async () => result),
      identity: vi.fn(async () => result),
      readiness: vi.fn(async () => result),
      activity: vi.fn(async () => result),
    };
    const controller = new CustomersController(
      service as never,
      new AuditContextFactory(),
      {} as never,
    );
    expect(await controller.list(query as never)).toBe(result);
    expect(await controller.configuration()).toBe(result);
    expect(await controller.get(12)).toBe(result);
    expect(await controller.representatives(12)).toBe(result.persons);
    expect(await controller.bankAccounts(12)).toBe(result.bankAccounts);
    expect(await controller.questionnaire(12)).toBe(result.questionnaire);
    expect(await controller.reviews(12)).toBe(result.reviews);
    expect(await controller.wallets(12)).toBe(result.wallets);
    await controller.notes(12, query as never);
    await controller.identity(12, 3);
    await controller.readiness(12, { representativeId: 3 });
    await controller.activity(12, query as never);
    expect(service.readiness).toHaveBeenCalledWith(12, 3);
  });
  it('requires an explicit policy for every route, including sensitive reads', () => {
    for (const method of Object.getOwnPropertyNames(
      CustomersController.prototype,
    ).filter((name) => name !== 'constructor')) {
      const handler = Reflect.get(
        CustomersController.prototype,
        method,
      ) as object;
      expect(Reflect.getMetadata('authorization:can', handler)).toBeDefined();
    }
  });
});

it('derives trusted context for protected history disclosure', async () => {
  const history = { reveal: vi.fn(async () => ({ changes: [] })) };
  const controller = new CustomersController(
    {} as never,
    new AuditContextFactory(),
    history as never,
  );
  const sessionUuid = randomUUID();
  await controller.revealHistory(
    12,
    randomUUID(),
    { userId: 1, sessionUuid } as AuthPrincipal,
    { id: randomUUID() } as never,
  );
  expect(history.reveal).toHaveBeenCalledWith(
    12,
    expect.any(String),
    expect.objectContaining({ userId: 1, sessionUuid }),
  );
});
