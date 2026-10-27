import { BadRequestException } from '@nestjs/common';
import { PasswordHasherService } from './password-hasher.service.js';

describe('PasswordHasherService', () => {
  const service = new PasswordHasherService();

  it('hashes and verifies a password with Argon2id', async () => {
    const encoded = await service.hash('correct horse battery staple');

    expect(encoded).toMatch(/^\$argon2id\$v=19\$m=65536,t=3,p=4\$/);
    await expect(
      service.verify(encoded, 'correct horse battery staple'),
    ).resolves.toBe(true);
    await expect(service.verify(encoded, 'wrong password')).resolves.toBe(
      false,
    );
    expect(service.needsRehash(encoded)).toBe(false);
  });

  it('performs a dummy derivation for an unknown account', async () => {
    await expect(service.verify(undefined, 'any password')).resolves.toBe(
      false,
    );
  });

  it('enforces the password length boundaries before hashing', async () => {
    await expect(service.hash('too short')).rejects.toBeInstanceOf(
      BadRequestException,
    );
    await expect(service.hash('x'.repeat(4_097))).rejects.toThrow(
      'Password is too long',
    );
  });

  it('fails closed for malformed hashes and overlong candidate passwords', async () => {
    await expect(service.verify('not-an-argon-hash', 'password')).resolves.toBe(
      false,
    );
    await expect(
      service.verify('not-an-argon-hash', 'x'.repeat(4_097)),
    ).resolves.toBe(false);
    expect(service.needsRehash('not-an-argon-hash')).toBe(true);
  });

  it('requires rehashing for valid obsolete or unsafe Argon2 parameters', () => {
    const salt = Buffer.alloc(16).toString('base64url');
    const hash = Buffer.alloc(32).toString('base64url');

    expect(
      service.needsRehash(`$argon2id$v=19$m=8192,t=3,p=4$${salt}$${hash}`),
    ).toBe(true);
    expect(
      service.needsRehash(`$argon2id$v=19$m=1,t=3,p=4$${salt}$${hash}`),
    ).toBe(true);
  });
});
