import { DocumentError } from '../documents.errors.js';
import { Inject, Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { mkdir, open, readFile, rename, chmod } from 'node:fs/promises';
import { join } from 'node:path';
import { isUUID } from 'class-validator';
import {
  documentsConfig,
  type RegisteredDocumentsConfig,
} from '../documents.config.js';

@Injectable()
export class DocumentStorageService {
  constructor(
    @Inject(documentsConfig.KEY)
    private readonly config: RegisteredDocumentsConfig,
  ) {}
  private path(key: string, staged: boolean): string {
    if (!this.config.storagePath || !isUUID(key))
      throw new DocumentError('document_storage_unavailable');
    return join(
      this.config.storagePath,
      `${key}.${staged ? 'staged' : 'blob'}`,
    );
  }
  async stage(key: string, bytes: Buffer): Promise<void> {
    const path = this.path(key, true);
    try {
      await mkdir(this.config.storagePath!, { recursive: true, mode: 0o700 });
      const file = await open(path, 'wx', 0o600);
      try {
        await file.writeFile(bytes);
        await file.sync();
      } finally {
        await file.close();
      }
      await this.syncDirectory();
    } catch {
      throw new DocumentError('document_storage_unavailable');
    }
  }
  private async syncDirectory(): Promise<void> {
    const directory = await open(this.config.storagePath!, 'r');
    try {
      await directory.sync();
    } finally {
      await directory.close();
    }
  }
  async load(
    key: string,
    sha256: string,
    availableOnly = false,
  ): Promise<Buffer> {
    try {
      let bytes: Buffer;
      try {
        bytes = await readFile(this.path(key, false));
      } catch (error) {
        if (availableOnly || (error as NodeJS.ErrnoException).code !== 'ENOENT')
          throw error;
        bytes = await readFile(this.path(key, true));
      }
      if (createHash('sha256').update(bytes).digest('hex') !== sha256)
        throw new Error();
      return bytes;
    } catch {
      throw new DocumentError('document_storage_unavailable');
    }
  }
  async finalize(key: string): Promise<void> {
    try {
      await rename(this.path(key, true), this.path(key, false));
      await chmod(this.path(key, false), 0o400);
      await this.syncDirectory();
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT')
        throw new DocumentError('document_storage_unavailable');
      // An earlier finalize may have succeeded before the metadata transaction failed.
      try {
        const file = await open(this.path(key, false), 'r');
        await file.close();
      } catch {
        throw new DocumentError('document_storage_unavailable');
      }
    }
  }
}
