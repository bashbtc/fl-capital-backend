import { gzipSync } from 'node:zlib';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { installGeoipDatabase } from './install-geoip-database.js';

describe('installGeoipDatabase', () => {
  const directories: string[] = [];

  afterEach(async () => {
    await Promise.all(
      directories
        .splice(0)
        .map((directory) => rm(directory, { recursive: true, force: true })),
    );
  });

  it.each([
    ['plain MMDB', (value: Buffer) => value, 'city.mmdb'],
    ['gzip MMDB', (value: Buffer) => gzipSync(value), 'city.mmdb.gz'],
  ])('installs a validated %s input', async (_label, encode, filename) => {
    const directory = await temporaryDirectory();
    const source = join(directory, filename);
    const target = join(directory, 'active.mmdb');
    await writeFile(source, encode(Buffer.from('valid-city-database')));

    await installGeoipDatabase(source, target, {
      validateDatabase: contentValidator,
    });

    await expect(readFile(target, 'utf8')).resolves.toBe('valid-city-database');
  });

  it('rejects a relative target and invalid gzip data', async () => {
    await expect(
      installGeoipDatabase('source.mmdb', 'relative.mmdb', {
        validateDatabase: contentValidator,
      }),
    ).rejects.toThrow('target path must be absolute');

    const directory = await temporaryDirectory();
    const source = join(directory, 'broken.gz');
    await writeFile(source, Buffer.from([0x1f, 0x8b, 0x00]));
    await expect(
      installGeoipDatabase(source, join(directory, 'active.mmdb'), {
        validateDatabase: contentValidator,
      }),
    ).rejects.toThrow();
    expect(await temporaryFiles(directory)).toEqual([]);
  });

  it('rejects invalid MMDB content and cleans temporary files', async () => {
    const directory = await temporaryDirectory();
    const source = join(directory, 'invalid.mmdb');
    await writeFile(source, 'invalid');

    await expect(
      installGeoipDatabase(source, join(directory, 'active.mmdb'), {
        validateDatabase: contentValidator,
      }),
    ).rejects.toThrow('invalid database');
    expect(await temporaryFiles(directory)).toEqual([]);
  });

  it('enforces the uncompressed size limit', async () => {
    const directory = await temporaryDirectory();
    const source = join(directory, 'large.mmdb.gz');
    await writeFile(source, gzipSync(Buffer.from('valid-city-database')));

    await expect(
      installGeoipDatabase(source, join(directory, 'active.mmdb'), {
        maximumBytes: 5,
        validateDatabase: contentValidator,
      }),
    ).rejects.toThrow('too large');
    expect(await temporaryFiles(directory)).toEqual([]);
  });

  it('atomically replaces the target and retains one valid rollback copy', async () => {
    const directory = await temporaryDirectory();
    const source = join(directory, 'next.mmdb');
    const target = join(directory, 'active.mmdb');
    await writeFile(source, 'valid-city-database-next');
    await writeFile(target, 'valid-city-database-current');

    await installGeoipDatabase(source, target, {
      validateDatabase: contentValidator,
    });

    await expect(readFile(target, 'utf8')).resolves.toBe(
      'valid-city-database-next',
    );
    await expect(readFile(`${target}.previous`, 'utf8')).resolves.toBe(
      'valid-city-database-current',
    );
    expect(await temporaryFiles(directory)).toEqual([]);
  });

  it('leaves the active and previous files usable after validation failure', async () => {
    const directory = await temporaryDirectory();
    const source = join(directory, 'next.mmdb');
    const target = join(directory, 'active.mmdb');
    await writeFile(source, 'invalid');
    await writeFile(target, 'valid-city-database-current');
    await writeFile(`${target}.previous`, 'valid-city-database-previous');

    await expect(
      installGeoipDatabase(source, target, {
        validateDatabase: contentValidator,
      }),
    ).rejects.toThrow('invalid database');
    await expect(readFile(target, 'utf8')).resolves.toBe(
      'valid-city-database-current',
    );
    await expect(readFile(`${target}.previous`, 'utf8')).resolves.toBe(
      'valid-city-database-previous',
    );
    expect(await temporaryFiles(directory)).toEqual([]);
  });

  async function temporaryDirectory(): Promise<string> {
    const directory = await mkdtemp(join(tmpdir(), 'flcapital-geoip-'));
    directories.push(directory);
    return directory;
  }
});

async function contentValidator(path: string): Promise<void> {
  if (!(await readFile(path, 'utf8')).startsWith('valid-city-database')) {
    throw new Error('invalid database');
  }
}

async function temporaryFiles(directory: string): Promise<string[]> {
  return (await readdir(directory)).filter((name) => name.endsWith('.tmp'));
}
