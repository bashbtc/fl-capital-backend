import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { generateOpenApi } from './generate-openapi.js';

async function checkOpenApi(): Promise<void> {
  const directory = await mkdtemp(join(tmpdir(), 'flcapital-openapi-'));
  const generatedPath = join(directory, 'openapi.json');

  try {
    await generateOpenApi(generatedPath);
    const [committed, generated] = await Promise.all([
      readFile(resolve(process.cwd(), 'openapi.json'), 'utf8'),
      readFile(generatedPath, 'utf8'),
    ]);

    if (committed !== generated) {
      throw new Error(
        'openapi.json is stale; run `npm run openapi:generate` and commit the result',
      );
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

await checkOpenApi();
