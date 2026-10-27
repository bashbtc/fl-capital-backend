import {
  ConflictException,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { normalizeEmail, UsersService } from './users.service.js';
import type { RoleCode } from '../../authorization/role-code.js';

const ROLE = { roleId: 1, code: 'user', name: 'User' };
const USER = {
  userId: 5,
  roleId: 1,
  role: ROLE,
  email: 'user@example.com',
  passwordHash: 'hash',
  mustChangePassword: false,
  temporaryPasswordExpiresAt: null,
  status: 'active',
  authVersion: 2,
  lastSignedInAt: null,
};

describe('UsersService', () => {
  it('normalizes email addresses consistently', () => {
    expect(normalizeEmail('  UsEr@Example.COM  ')).toBe('user@example.com');
    expect(normalizeEmail('Ａ@example.com')).toBe('a@example.com');
  });

  it('loads a sign-in user with its hash and role', async () => {
    const fixture = createFixture();
    fixture.query.getOne.mockResolvedValue(USER);

    await expect(
      fixture.service.findForSignIn(' USER@example.com '),
    ).resolves.toBe(USER);
    expect(fixture.query.addSelect).toHaveBeenCalledWith('user.passwordHash');
    expect(fixture.query.innerJoinAndSelect).toHaveBeenCalledWith(
      'user.role',
      'role',
    );
    expect(fixture.query.where).toHaveBeenCalledWith('user.email = :email', {
      email: USER.email,
    });
  });

  it('provisions a normalized user with a temporary password', async () => {
    const fixture = createFixture();
    fixture.roles.findOneBy.mockResolvedValue(ROLE);
    fixture.users.existsBy.mockResolvedValue(false);
    fixture.passwords.hash.mockResolvedValue('temporary-hash');
    fixture.users.create.mockImplementation((value) => value);
    fixture.users.save.mockImplementation(async (value) => ({
      ...value,
      userId: USER.userId,
    }));

    const result = await fixture.service.provision(
      ' USER@Example.com ',
      'user',
    );

    expect(result.user.email).toBe(USER.email);
    expect(result.temporaryPassword).toMatch(/^[A-Za-z0-9_-]{24}$/);
    expect(result.user.role).toBe(ROLE);
    expect(result.user.mustChangePassword).toBe(true);
    expect(result.user.temporaryPasswordExpiresAt).toBeInstanceOf(Date);
  });

  it('rejects an unknown role and duplicate email', async () => {
    const missingRole = createFixture();
    missingRole.roles.findOneBy.mockResolvedValue(null);
    await expect(
      missingRole.service.provision(USER.email, 'missing' as RoleCode),
    ).rejects.toEqual(new NotFoundException('Role not found'));

    const duplicate = createFixture();
    duplicate.roles.findOneBy.mockResolvedValue(ROLE);
    duplicate.users.existsBy.mockResolvedValue(true);
    await expect(
      duplicate.service.provision(USER.email, 'user'),
    ).rejects.toEqual(
      new ConflictException('A user with this email already exists'),
    );
  });

  it('maps only PostgreSQL unique violations to a conflict', async () => {
    const fixture = createFixture();
    fixture.roles.findOneBy.mockResolvedValue(ROLE);
    fixture.users.existsBy.mockResolvedValue(false);
    fixture.passwords.hash.mockResolvedValue('hash');
    fixture.users.create.mockImplementation((value) => value);
    fixture.users.save.mockRejectedValue({ code: '23505' });
    await expect(fixture.service.provision(USER.email, 'user')).rejects.toEqual(
      new ConflictException('A user with this email already exists'),
    );

    fixture.users.save.mockRejectedValue(new Error('connection lost'));
    await expect(fixture.service.provision(USER.email, 'user')).rejects.toThrow(
      'connection lost',
    );
  });

  it('atomically completes an unexpired temporary password', async () => {
    const fixture = createFixture();
    const temporaryUser = {
      ...USER,
      mustChangePassword: true,
      temporaryPasswordExpiresAt: new Date(Date.now() + 60_000),
    };
    fixture.query.getOne.mockResolvedValue(temporaryUser);
    fixture.passwords.verify
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce(false);
    fixture.passwords.hash.mockResolvedValue('new-hash');
    fixture.query.execute.mockResolvedValue({ affected: 1 });

    const result = await fixture.service.completeTemporaryPassword(
      USER.email,
      'temporary',
      'new-password',
    );

    expect(result.authVersion).toBe(USER.authVersion + 1);
    expect(result.mustChangePassword).toBe(false);
    expect(result.temporaryPasswordExpiresAt).toBeNull();
    expect(fixture.query.set).toHaveBeenCalledWith(
      expect.objectContaining({ passwordHash: 'new-hash' }),
    );
  });

  it('rejects the temporary password as the new permanent password', async () => {
    const fixture = createFixture();
    fixture.query.getOne.mockResolvedValue({
      ...USER,
      mustChangePassword: true,
      temporaryPasswordExpiresAt: new Date(Date.now() + 60_000),
    });
    fixture.passwords.verify
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce(true);

    await expect(
      fixture.service.completeTemporaryPassword(
        USER.email,
        'temporary',
        'temporary',
      ),
    ).rejects.toEqual(new ConflictException('New password must be different'));
    expect(fixture.passwords.hash).not.toHaveBeenCalled();
    expect(fixture.query.execute).not.toHaveBeenCalled();
  });

  it.each([
    ['missing user', null, true],
    ['wrong password', USER, false],
    ['not temporary', USER, true],
    [
      'expired',
      {
        ...USER,
        mustChangePassword: true,
        temporaryPasswordExpiresAt: new Date(0),
      },
      true,
    ],
    [
      'disabled',
      {
        ...USER,
        status: 'disabled',
        mustChangePassword: true,
        temporaryPasswordExpiresAt: new Date(Date.now() + 60_000),
      },
      true,
    ],
  ])(
    'rejects a %s temporary-password completion',
    async (_label, user, valid) => {
      const fixture = createFixture();
      fixture.query.getOne.mockResolvedValue(user);
      fixture.passwords.verify.mockResolvedValue(valid);

      await expect(
        fixture.service.completeTemporaryPassword(
          USER.email,
          'temporary',
          'new-password',
        ),
      ).rejects.toEqual(
        new UnauthorizedException('Temporary password is invalid or expired'),
      );
    },
  );

  it('rejects a temporary-password race loser', async () => {
    const fixture = createFixture();
    fixture.query.getOne.mockResolvedValue({
      ...USER,
      mustChangePassword: true,
      temporaryPasswordExpiresAt: new Date(Date.now() + 60_000),
    });
    fixture.passwords.verify
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce(false);
    fixture.passwords.hash.mockResolvedValue('new-hash');
    fixture.query.execute.mockResolvedValue({ affected: 0 });

    await expect(
      fixture.service.completeTemporaryPassword(
        USER.email,
        'temporary',
        'new-password',
      ),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('changes a valid password and rejects invalid or unchanged passwords', async () => {
    const fixture = createFixture();
    fixture.query.getOne.mockResolvedValue({ ...USER });
    fixture.passwords.verify
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce(false);
    fixture.passwords.hash.mockResolvedValue('new-hash');
    fixture.users.update.mockResolvedValue({ affected: 1 });

    const changed = await fixture.service.changePassword(
      USER.userId,
      'old-password',
      'new-password',
    );
    expect(changed.authVersion).toBe(USER.authVersion + 1);
    expect(changed.passwordHash).toBe('new-hash');
    expect(fixture.users.update).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: USER.userId,
        authVersion: USER.authVersion,
        deletedAt: expect.anything(),
      }),
      { passwordHash: 'new-hash', authVersion: USER.authVersion + 1 },
    );

    fixture.query.getOne.mockResolvedValue(null);
    fixture.passwords.verify.mockResolvedValue(false);
    await expect(
      fixture.service.changePassword(USER.userId, 'wrong', 'new'),
    ).rejects.toEqual(new UnauthorizedException('Current password is invalid'));

    fixture.query.getOne.mockResolvedValue({ ...USER });
    fixture.passwords.verify.mockResolvedValue(true);
    await expect(
      fixture.service.changePassword(USER.userId, 'old', 'same'),
    ).rejects.toEqual(new ConflictException('New password must be different'));

    fixture.query.getOne.mockResolvedValue({ ...USER });
    fixture.passwords.verify
      .mockReset()
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce(false);
    fixture.users.update.mockResolvedValue({ affected: 0 });
    await expect(
      fixture.service.changePassword(USER.userId, 'old', 'new'),
    ).rejects.toEqual(new UnauthorizedException('Current password is invalid'));
  });

  it('increments auth versions and updates a hash without invalidation', async () => {
    const fixture = createFixture();
    fixture.dataSource.query.mockResolvedValue([[{ auth_version: 4 }], 1]);

    await expect(
      fixture.service.incrementAuthVersion(USER.userId),
    ).resolves.toBe(4);
    await fixture.service.updateHashWithoutInvalidating(
      USER.userId,
      'new-hash',
    );
    expect(fixture.users.update).toHaveBeenCalledWith(
      expect.objectContaining({ userId: USER.userId }),
      { passwordHash: 'new-hash' },
    );

    fixture.dataSource.query.mockResolvedValue([[], 0]);
    await expect(fixture.service.incrementAuthVersion(404)).rejects.toEqual(
      new NotFoundException('User not found'),
    );
  });
});

function createFixture() {
  const query = chain({
    getOne: vi.fn(),
    execute: vi.fn(),
  });
  const users = {
    createQueryBuilder: vi.fn().mockReturnValue(query),
    existsBy: vi.fn(),
    create: vi.fn(),
    save: vi.fn(),
    findOne: vi.fn(),
    update: vi.fn().mockResolvedValue({ affected: 1 }),
  };
  const roles = { findOneBy: vi.fn() };
  const dataSource = { query: vi.fn() };
  const passwords = {
    hash: vi.fn(),
    verify: vi.fn(),
  };
  const config = { temporaryPasswordSeconds: 86_400 };
  const service = new UsersService(
    users as never,
    roles as never,
    dataSource as never,
    passwords as never,
    config as never,
  );
  return { service, users, roles, dataSource, passwords, query };
}

function chain(extra: Record<string, ReturnType<typeof vi.fn>>) {
  const value: Record<string, ReturnType<typeof vi.fn>> = {
    addSelect: vi.fn(),
    innerJoinAndSelect: vi.fn(),
    where: vi.fn(),
    update: vi.fn(),
    set: vi.fn(),
    andWhere: vi.fn(),
    ...extra,
  };
  for (const method of Object.values(value)) {
    if (!method.getMockImplementation()) {
      method.mockReturnValue(value);
    }
  }
  return value;
}
