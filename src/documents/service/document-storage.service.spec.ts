import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { DocumentStorageService } from './document-storage.service.js';

describe('DocumentStorageService', () => {
  let directory: string, storage: DocumentStorageService;
  const bytes = Buffer.from('Synthetic private original'),
    hash = createHash('sha256').update(bytes).digest('hex');
  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'customer-storage-'));
    storage = new DocumentStorageService({
      storagePath: directory,
    });
  });
  afterEach(async () => {
    await rm(directory, { recursive: true, force: true });
  });
  it('durably stages and finalizes exact bytes with private read permissions', async () => {
    const key = randomUUID();
    await storage.stage(key, bytes);
    expect((await stat(join(directory, `${key}.staged`))).mode & 0o777).toBe(
      0o600,
    );
    expect(await storage.load(key, hash)).toEqual(bytes);
    await expect(storage.load(key, hash, true)).rejects.toThrow(
      'document_storage_unavailable',
    );
    await storage.finalize(key);
    await storage.finalize(key);
    expect(await storage.load(key, hash, true)).toEqual(bytes);
    expect((await stat(join(directory, `${key}.blob`))).mode & 0o777).toBe(
      0o400,
    );
    expect(await readFile(join(directory, `${key}.blob`))).toEqual(bytes);
  });
  it('rejects path traversal, duplicate keys, unavailable storage and changed content', async () => {
    await expect(storage.stage('../../private', bytes)).rejects.toThrow(
      'document_storage_unavailable',
    );
    const key = randomUUID();
    await storage.stage(key, bytes);
    await expect(storage.stage(key, bytes)).rejects.toThrow(
      'document_storage_unavailable',
    );
    await writeFile(join(directory, `${key}.staged`), 'tampered');
    await expect(storage.load(key, hash)).rejects.toThrow(
      'document_storage_unavailable',
    );
    await expect(storage.load(randomUUID(), hash)).rejects.toThrow(
      'document_storage_unavailable',
    );
    const disabled = new DocumentStorageService({
      storagePath: null,
    });
    await expect(disabled.stage(randomUUID(), bytes)).rejects.toThrow(
      'document_storage_unavailable',
    );
  });
});
