import { CustomerError } from '../customers.errors.js';
import { Inject, Injectable } from '@nestjs/common';
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from 'node:crypto';
import {
  customersConfig,
  type RegisteredCustomersConfig,
} from '../customers.config.js';

@Injectable()
export class CustomerPrivacyService {
  private readonly keys: ReadonlyMap<string, Buffer>;
  private readonly current: string;
  constructor(@Inject(customersConfig.KEY) config: RegisteredCustomersConfig) {
    this.keys = new Map(
      config.encryptionKeys.map((secret) => {
        const key = createHash('sha256').update(secret).digest();
        return [
          createHash('sha256').update(key).digest('hex').slice(0, 16),
          key,
        ];
      }),
    );
    this.current = this.keys.keys().next().value!;
  }
  encrypt(value: object, binding: string): string {
    const nonce = randomBytes(12);
    const cipher = createCipheriv(
      'aes-256-gcm',
      this.keys.get(this.current)!,
      nonce,
    );
    cipher.setAAD(Buffer.from(binding));
    const ciphertext = Buffer.concat([
      cipher.update(JSON.stringify(value), 'utf8'),
      cipher.final(),
    ]);
    return [
      'v1',
      this.current,
      nonce.toString('base64url'),
      cipher.getAuthTag().toString('base64url'),
      ciphertext.toString('base64url'),
    ].join('.');
  }
  decrypt<T>(value: string, binding: string): T {
    try {
      const [version, id, nonce, tag, ciphertext, extra] = value.split('.');
      if (
        version !== 'v1' ||
        !id ||
        !nonce ||
        !tag ||
        !ciphertext ||
        extra ||
        !this.keys.has(id)
      )
        throw new Error();
      const decipher = createDecipheriv(
        'aes-256-gcm',
        this.keys.get(id)!,
        Buffer.from(nonce, 'base64url'),
      );
      decipher.setAAD(Buffer.from(binding));
      decipher.setAuthTag(Buffer.from(tag, 'base64url'));
      const plain = Buffer.concat([
        decipher.update(Buffer.from(ciphertext, 'base64url')),
        decipher.final(),
      ]);
      return JSON.parse(plain.toString('utf8')) as T;
    } catch {
      throw new CustomerError('customer_private_data_unavailable');
    }
  }
}
