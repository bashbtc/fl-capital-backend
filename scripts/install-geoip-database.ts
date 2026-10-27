import { createReadStream, createWriteStream } from 'node:fs';
import {
  chmod,
  copyFile,
  open as openFile,
  rename,
  stat,
  unlink,
} from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { isAbsolute, resolve, dirname, basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createGunzip } from 'node:zlib';
import { open, type CityResponse } from 'maxmind';

const DEFAULT_MAXIMUM_BYTES = 256 * 1024 * 1024;

export interface InstallGeoipDatabaseOptions {
  maximumBytes?: number;
  validateDatabase?: (path: string) => Promise<void>;
}

export async function installGeoipDatabase(
  sourcePath: string,
  targetPath: string,
  options: InstallGeoipDatabaseOptions = {},
): Promise<void> {
  if (!isAbsolute(targetPath)) {
    throw new Error('The GeoIP target path must be absolute');
  }

  const source = resolve(sourcePath);
  const destinationDirectory = dirname(targetPath);
  const suffix = `${process.pid}.${randomUUID()}.tmp`;
  const candidate = join(
    destinationDirectory,
    `.${basename(targetPath)}.${suffix}`,
  );
  const previous = `${targetPath}.previous`;
  const previousCandidate = join(
    destinationDirectory,
    `.${basename(previous)}.${suffix}`,
  );
  const validateDatabase = options.validateDatabase ?? validateCityDatabase;

  try {
    await writeCandidate(
      source,
      candidate,
      options.maximumBytes ?? DEFAULT_MAXIMUM_BYTES,
    );
    await validateDatabase(candidate);
    await chmod(candidate, 0o640);

    if (await isValidExistingDatabase(targetPath, validateDatabase)) {
      await copyFile(targetPath, previousCandidate);
      await chmod(previousCandidate, 0o640);
      await validateDatabase(previousCandidate);
      await rename(previousCandidate, previous);
    }

    await rename(candidate, targetPath);
  } finally {
    await removeIfPresent(candidate);
    await removeIfPresent(previousCandidate);
  }
}

async function writeCandidate(
  sourcePath: string,
  candidatePath: string,
  maximumBytes: number,
): Promise<void> {
  const source = await stat(sourcePath);
  if (!source.isFile()) {
    throw new Error('The GeoIP source must be a regular file');
  }

  const gzip = await hasGzipHeader(sourcePath);
  let bytesWritten = 0;
  const limiter = new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      bytesWritten += chunk.length;
      if (bytesWritten > maximumBytes) {
        callback(new Error('The uncompressed GeoIP database is too large'));
        return;
      }
      callback(null, chunk);
    },
  });
  const output = createWriteStream(candidatePath, {
    flags: 'wx',
    mode: 0o640,
  });

  if (gzip) {
    await pipeline(
      createReadStream(sourcePath),
      createGunzip(),
      limiter,
      output,
    );
  } else {
    await pipeline(createReadStream(sourcePath), limiter, output);
  }
}

async function hasGzipHeader(path: string): Promise<boolean> {
  const handle = await openFile(path, 'r');
  try {
    const header = Buffer.alloc(2);
    const { bytesRead } = await handle.read(header, 0, header.length, 0);
    return bytesRead === 2 && header[0] === 0x1f && header[1] === 0x8b;
  } finally {
    await handle.close();
  }
}

async function validateCityDatabase(path: string): Promise<void> {
  const reader = await open<CityResponse>(path);
  if (!/city/i.test(reader.metadata.databaseType)) {
    throw new Error('The MMDB file is not a city database');
  }
}

async function isValidExistingDatabase(
  path: string,
  validateDatabase: (path: string) => Promise<void>,
): Promise<boolean> {
  try {
    const details = await stat(path);
    if (!details.isFile()) {
      return false;
    }
    await validateDatabase(path);
    return true;
  } catch {
    return false;
  }
}

async function removeIfPresent(path: string): Promise<void> {
  try {
    await unlink(path);
  } catch (error) {
    if (
      typeof error !== 'object' ||
      error === null ||
      !('code' in error) ||
      error.code !== 'ENOENT'
    ) {
      throw error;
    }
  }
}

const invokedPath = process.argv[1] ? resolve(process.argv[1]) : '';
if (invokedPath === fileURLToPath(import.meta.url)) {
  const [sourcePath, targetPath] = process.argv.slice(2);
  if (!sourcePath || !targetPath) {
    process.stderr.write(
      'Usage: npm run geoip:install -- <downloaded-mmdb-or-gzip> <absolute-target-path>\n',
    );
    process.exitCode = 1;
  } else {
    installGeoipDatabase(sourcePath, targetPath)
      .then(() => {
        process.stdout.write(
          'GeoIP database installed; restart the application manually to activate it.\n',
        );
      })
      .catch((error: unknown) => {
        const message =
          error instanceof Error ? error.message : 'Unknown error';
        process.stderr.write(`GeoIP installation failed: ${message}\n`);
        process.exitCode = 1;
      });
  }
}
