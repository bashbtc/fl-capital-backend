import {
  argon2,
  randomBytes,
  timingSafeEqual,
  type Argon2Parameters,
} from 'node:crypto';
import { BadRequestException, Injectable } from '@nestjs/common';

const CURRENT_PARAMETERS = {
  memory: 65_536,
  passes: 3,
  parallelism: 4,
  tagLength: 32,
} as const;
const MAX_PASSWORD_BYTES = 4_096;
const MIN_PASSWORD_CHARACTERS = 12;
const DUMMY_HASH = `$argon2id$v=19$m=65536,t=3,p=4$${Buffer.alloc(16).toString('base64url')}$${Buffer.alloc(32).toString('base64url')}`;

interface ParsedHash {
  memory: number;
  passes: number;
  parallelism: number;
  salt: Buffer;
  hash: Buffer;
}

function derive(parameters: Argon2Parameters): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    argon2('argon2id', parameters, (error, derivedKey) => {
      if (error) {
        reject(error);
        return;
      }

      resolve(derivedKey);
    });
  });
}

function normalizedPassword(password: string): Buffer {
  const value = password.normalize('NFKC');
  const bytes = Buffer.from(value, 'utf8');

  if (bytes.length > MAX_PASSWORD_BYTES) {
    throw new BadRequestException('Password is too long');
  }

  return bytes;
}

function parseHash(encoded: string): ParsedHash | null {
  const match =
    /^\$argon2id\$v=19\$m=(\d+),t=(\d+),p=(\d+)\$([A-Za-z0-9_-]+)\$([A-Za-z0-9_-]+)$/.exec(
      encoded,
    );

  if (!match) {
    return null;
  }

  const [, memoryText, passesText, parallelismText, saltText, hashText] = match;
  const memory = Number(memoryText);
  const passes = Number(passesText);
  const parallelism = Number(parallelismText);
  const salt = Buffer.from(saltText, 'base64url');
  const hash = Buffer.from(hashText, 'base64url');

  if (
    !Number.isSafeInteger(memory) ||
    memory < 8_192 ||
    memory > 262_144 ||
    !Number.isSafeInteger(passes) ||
    passes < 1 ||
    passes > 10 ||
    !Number.isSafeInteger(parallelism) ||
    parallelism < 1 ||
    parallelism > 16 ||
    salt.length < 16 ||
    salt.length > 64 ||
    hash.length < 16 ||
    hash.length > 64
  ) {
    return null;
  }

  return { memory, passes, parallelism, salt, hash };
}

@Injectable()
export class PasswordHasherService {
  async hash(password: string): Promise<string> {
    const normalized = password.normalize('NFKC');

    if (normalized.length < MIN_PASSWORD_CHARACTERS) {
      throw new BadRequestException(
        `Password must contain at least ${MIN_PASSWORD_CHARACTERS} characters`,
      );
    }

    const message = normalizedPassword(normalized);
    const salt = randomBytes(16);
    const hash = await derive({ message, nonce: salt, ...CURRENT_PARAMETERS });

    return `$argon2id$v=19$m=${CURRENT_PARAMETERS.memory},t=${CURRENT_PARAMETERS.passes},p=${CURRENT_PARAMETERS.parallelism}$${salt.toString('base64url')}$${hash.toString('base64url')}`;
  }

  async verify(
    encoded: string | null | undefined,
    password: string,
  ): Promise<boolean> {
    const parsed = parseHash(encoded ?? DUMMY_HASH) ?? parseHash(DUMMY_HASH);

    if (!parsed) {
      throw new Error('Internal dummy password hash is invalid');
    }

    let message: Buffer;

    try {
      message = normalizedPassword(password);
    } catch {
      message = Buffer.from('invalid-overlong-password', 'utf8');
    }

    const actual = await derive({
      message,
      nonce: parsed.salt,
      memory: parsed.memory,
      passes: parsed.passes,
      parallelism: parsed.parallelism,
      tagLength: parsed.hash.length,
    });

    return (
      encoded !== null &&
      encoded !== undefined &&
      timingSafeEqual(actual, parsed.hash)
    );
  }

  needsRehash(encoded: string): boolean {
    const parsed = parseHash(encoded);

    return (
      parsed === null ||
      parsed.memory !== CURRENT_PARAMETERS.memory ||
      parsed.passes !== CURRENT_PARAMETERS.passes ||
      parsed.parallelism !== CURRENT_PARAMETERS.parallelism ||
      parsed.hash.length !== CURRENT_PARAMETERS.tagLength
    );
  }
}
