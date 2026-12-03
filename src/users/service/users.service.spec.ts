import { normalizeEmail, UsersService } from './users.service.js';
import { UserError } from '../users.errors.js';
import type { RoleCode } from '../../authorization/role-code.js';

const ROLE = { roleId: 1, code: 'user', name: 'User' };
const PROFILE = { firstName: 'Test', middleName: 'Middle', lastName: 'User' };
const USER = {
  userId: 5,
  roleId: 1,
  role: ROLE,
  ...PROFILE,
  email: 'user@example.com',
  passwordHash: 'hash',
  mustChangePassword: false,
  temporaryPasswordExpiresAt: null,
  status: 'active',
  authVersion: 2,
  lastSignedInAt: null,
};
const pending = () => ({
  ...USER,
  mustChangePassword: true,
  temporaryPasswordExpiresAt: new Date(Date.now() + 60000),
});
function fixture() {
  const repository = {
    findForSignIn: vi.fn().mockResolvedValue({ ...USER }),
    findForPasswordChange: vi.fn().mockResolvedValue({ ...USER }),
    findRole: vi.fn().mockResolvedValue(ROLE),
    emailIsReserved: vi.fn().mockResolvedValue(false),
    createTemporaryUser: vi.fn().mockImplementation(async (input) => ({
      ...input,
      userId: 5,
      mustChangePassword: true,
    })),
    completeTemporaryPassword: vi.fn().mockResolvedValue(true),
    changePassword: vi.fn().mockResolvedValue(true),
    incrementAuthVersion: vi.fn().mockResolvedValue(4),
    upgradePasswordHash: vi.fn(),
  };
  const passwords = {
    hash: vi.fn().mockResolvedValue('new-hash'),
    verify: vi.fn(),
  };
  const service = new UsersService(
    repository as never,
    passwords as never,
    { temporaryPasswordSeconds: 86400 } as never,
  );
  return { service, repository, passwords };
}
describe('UsersService', () => {
  it('normalizes Unicode email and passes it to the sign-in repository', async () => {
    expect(normalizeEmail('  UsEr@Example.COM  ')).toBe(USER.email);
    expect(normalizeEmail('Ａ@example.com')).toBe('a@example.com');
    const f = fixture();
    await expect(
      f.service.findForSignIn(' USER@Example.com '),
    ).resolves.toMatchObject({ userId: 5 });
    expect(f.repository.findForSignIn).toHaveBeenCalledWith(USER.email);
  });
  it('provisions normalized names and email with a random temporary password', async () => {
    const f = fixture();
    const result = await f.service.provision(
      ' USER@Example.com ',
      'user',
      PROFILE,
    );
    expect(result.temporaryPassword).toMatch(/^[A-Za-z0-9_-]{24}$/u);
    expect(f.repository.createTemporaryUser).toHaveBeenCalledWith(
      expect.objectContaining({
        email: USER.email,
        ...PROFILE,
        role: ROLE,
        temporaryPasswordExpiresAt: expect.any(Date),
        passwordHash: 'new-hash',
      }),
    );
    expect(result.user.role).toBe(ROLE);
  });
  it('rejects an unknown role and a reserved email', async () => {
    const f = fixture();
    f.repository.findRole.mockResolvedValueOnce(null);
    await expect(
      f.service.provision(USER.email, 'missing' as RoleCode, PROFILE),
    ).rejects.toEqual(new UserError('user_role_not_found'));
    f.repository.emailIsReserved.mockResolvedValue(true);
    await expect(
      f.service.provision(USER.email, 'user', PROFILE),
    ).rejects.toEqual(new UserError('user_email_reserved'));
    expect(f.repository.createTemporaryUser).not.toHaveBeenCalled();
  });
  it('preserves repository error classification rather than interpreting PostgreSQL', async () => {
    const f = fixture();
    const conflict = new UserError('user_email_reserved');
    f.repository.createTemporaryUser.mockRejectedValueOnce(conflict);
    await expect(f.service.provision(USER.email, 'user', PROFILE)).rejects.toBe(
      conflict,
    );
    const failure = Object.assign(new Error('database failure'), {
      code: '23505',
      constraint: 'unrelated_audit_constraint',
    });
    f.repository.createTemporaryUser.mockRejectedValueOnce(failure);
    await expect(f.service.provision(USER.email, 'user', PROFILE)).rejects.toBe(
      failure,
    );
  });
  it('atomically completes a temporary credential and updates the returned user', async () => {
    const f = fixture();
    f.repository.findForSignIn.mockResolvedValue(pending() as never);
    f.passwords.verify.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    const result = await f.service.completeTemporaryPassword(
      USER.email,
      'temporary',
      'new-password',
    );
    expect(result).toMatchObject({
      authVersion: 3,
      mustChangePassword: false,
      temporaryPasswordExpiresAt: null,
    });
    expect(f.repository.completeTemporaryPassword).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 5 }),
      'new-hash',
    );
  });
  it('rejects reuse of a temporary password as permanent', async () => {
    const f = fixture();
    f.repository.findForSignIn.mockResolvedValue(pending() as never);
    f.passwords.verify.mockResolvedValue(true);
    await expect(
      f.service.completeTemporaryPassword(USER.email, 'same', 'same'),
    ).rejects.toEqual(new UserError('password_unchanged'));
    expect(f.repository.completeTemporaryPassword).not.toHaveBeenCalled();
  });
  it.each([
    ['missing', null, true],
    ['wrong', USER, false],
    ['not temporary', USER, true],
    [
      'expired',
      { ...pending(), temporaryPasswordExpiresAt: new Date(0) },
      true,
    ],
    [
      'missing expiry',
      { ...pending(), temporaryPasswordExpiresAt: null },
      true,
    ],
    ['disabled', { ...pending(), status: 'disabled' }, true],
  ])(
    'rejects %s temporary credentials without revealing which check failed',
    async (_name, user, valid) => {
      const f = fixture();
      f.repository.findForSignIn.mockResolvedValue(user);
      f.passwords.verify.mockResolvedValue(valid);
      await expect(
        f.service.completeTemporaryPassword(
          USER.email,
          'temporary',
          'new-password',
        ),
      ).rejects.toEqual(new UserError('temporary_password_invalid'));
    },
  );
  it('rejects a concurrent temporary-password race loser', async () => {
    const f = fixture();
    f.repository.findForSignIn.mockResolvedValue(pending() as never);
    f.passwords.verify.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    f.repository.completeTemporaryPassword.mockResolvedValue(false);
    await expect(
      f.service.completeTemporaryPassword(
        USER.email,
        'temporary',
        'new-password',
      ),
    ).rejects.toMatchObject({ code: 'temporary_password_invalid' });
  });
  it('changes a password using the repository version guard', async () => {
    const f = fixture();
    f.passwords.verify.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    const result = await f.service.changePassword(
      5,
      'old-password',
      'new-password',
    );
    expect(result).toMatchObject({ authVersion: 3, passwordHash: 'new-hash' });
    expect(f.repository.changePassword).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 5 }),
      'new-hash',
    );
  });
  it.each([null, { ...USER, status: 'disabled' }, USER])(
    'rejects absent/disabled users and wrong current passwords',
    async (user) => {
      const f = fixture();
      f.repository.findForPasswordChange.mockResolvedValue(user);
      f.passwords.verify.mockResolvedValue(false);
      await expect(
        f.service.changePassword(5, 'wrong', 'new'),
      ).rejects.toMatchObject({ code: 'current_password_invalid' });
    },
  );
  it('rejects an unchanged password and a concurrent version change', async () => {
    const f = fixture();
    f.passwords.verify.mockResolvedValue(true);
    await expect(
      f.service.changePassword(5, 'same', 'same'),
    ).rejects.toMatchObject({ code: 'password_unchanged' });
    f.passwords.verify
      .mockReset()
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce(false);
    f.repository.changePassword.mockResolvedValue(false);
    await expect(
      f.service.changePassword(5, 'old', 'new'),
    ).rejects.toMatchObject({ code: 'current_password_invalid' });
  });
  it('increments auth version and upgrades the password hash without session invalidation', async () => {
    const f = fixture();
    await expect(f.service.incrementAuthVersion(5)).resolves.toBe(4);
    await f.service.updateHashWithoutInvalidating(5, 'new-hash');
    expect(f.repository.upgradePasswordHash).toHaveBeenCalledWith(
      5,
      'new-hash',
    );
    f.repository.incrementAuthVersion.mockResolvedValue(null);
    await expect(f.service.incrementAuthVersion(404)).rejects.toMatchObject({
      code: 'user_not_found',
    });
  });
});
