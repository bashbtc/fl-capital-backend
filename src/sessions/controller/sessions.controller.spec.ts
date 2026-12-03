import type { Request, Response } from 'express';
import { SessionsController } from './sessions.controller.js';

const PRINCIPAL = {
  userId: 3,
  email: 'user@example.com',
  role: { roleId: 1, code: 'user' as const, name: 'User' },
  sessionUuid: '76ce3fdd-9e35-46b8-b42b-0587c09591c9',
  authenticationMethods: ['pwd', 'mfa'] as const,
  mfaEnrollmentRequired: false,
};

describe('SessionsController', () => {
  it('lists sessions and clears cookies only when the current one is revoked', async () => {
    const sessions = {
      list: vi.fn().mockResolvedValue([{ id: PRINCIPAL.sessionUuid }]),
      revokeOwned: vi.fn().mockResolvedValue(undefined),
    };
    const cookies = { clear: vi.fn() };
    const controller = new SessionsController(
      sessions as never,
      cookies as never,
      {} as never,
    );
    const response = {} as Response;

    await expect(controller.list(PRINCIPAL, {} as Request)).resolves.toEqual([
      { id: PRINCIPAL.sessionUuid },
    ]);
    await controller.revoke(
      PRINCIPAL,
      '21b2a04a-d00b-4e25-b221-d6bb0f7ca7a7',
      response,
    );
    expect(cookies.clear).not.toHaveBeenCalled();
    await controller.revoke(PRINCIPAL, PRINCIPAL.sessionUuid, response);
    expect(cookies.clear).toHaveBeenCalledOnce();
  });

  it('lists activity for an owned session with pagination inputs', async () => {
    const page = { items: [], nextCursor: null };
    const sessions = { activity: vi.fn().mockResolvedValue(page) };
    const controller = new SessionsController(
      sessions as never,
      { clear: vi.fn() } as never,
      {} as never,
    );

    await expect(
      controller.activity(PRINCIPAL, PRINCIPAL.sessionUuid, {
        cursor: 'cursor',
        limit: 25,
      }),
    ).resolves.toBe(page);
    expect(sessions.activity).toHaveBeenCalledWith(
      PRINCIPAL.userId,
      PRINCIPAL.sessionUuid,
      'cursor',
      25,
    );
  });
});
