import type { DataSource } from 'typeorm';
import { RoleEntity } from '../../src/users/entity/role.entity.js';
import { UserEntity } from '../../src/users/entity/user.entity.js';
import type { UserStatus } from '../../src/users/user-status.js';
import type { RoleCode } from '../../src/authorization/role-code.js';

interface TestUserOptions {
  email?: string;
  passwordHash?: string;
  roleCode?: RoleCode;
  status?: UserStatus;
  authVersion?: number;
  mustChangePassword?: boolean;
  temporaryPasswordExpiresAt?: Date | null;
}

let sequence = 0;

export async function createTestUser(
  dataSource: DataSource,
  options: TestUserOptions = {},
): Promise<UserEntity> {
  sequence += 1;
  const role = await dataSource.getRepository(RoleEntity).findOneByOrFail({
    code: options.roleCode ?? 'user',
  });
  const userRepository = dataSource.getRepository(UserEntity);
  const mustChangePassword = options.mustChangePassword ?? false;
  const user = await userRepository.save(
    userRepository.create({
      roleId: role.roleId,
      email: options.email ?? `user-${sequence}@example.com`,
      passwordHash: options.passwordHash ?? 'not-used-by-this-test',
      mustChangePassword,
      temporaryPasswordExpiresAt: mustChangePassword
        ? (options.temporaryPasswordExpiresAt ?? new Date(Date.now() + 60_000))
        : null,
      status: options.status ?? 'active',
      authVersion: options.authVersion ?? 1,
      lastSignedInAt: null,
    }),
  );

  user.role = role;
  return user;
}
