import { readFile } from 'node:fs/promises';
import dataSource from '../src/database/data-source.js';
import { parseVerifiedUserNames } from '../src/users/user-profile.js';
import { UserNameBackfillRepository } from '../src/users/repository/user-name-backfill.repository.js';

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  if (
    args.length &&
    !(
      args[0] === '--file' &&
      args[1] &&
      args.length <= 3 &&
      (!args[2] || args[2] === '--apply')
    )
  ) {
    throw new Error(
      'Usage: npm run users:names -- [--file /secure/verified-names.json [--apply]]',
    );
  }
  const rows = args[1]
    ? parseVerifiedUserNames(
        JSON.parse(await readFile(args[1], 'utf8')) as unknown,
      )
    : null;
  await dataSource.initialize();
  try {
    const repository = new UserNameBackfillRepository(dataSource);
    const before = await repository.countInvalidNamesIncludingDeleted();
    const result = rows
      ? await repository.applyVerifiedNamesIncludingDeleted(
          rows,
          args[2] === '--apply',
        )
      : null;
    console.log(
      JSON.stringify({
        mode: args[2] === '--apply' ? 'apply' : 'read-only',
        invalidBefore: before,
        result,
        invalidAfter: await repository.countInvalidNamesIncludingDeleted(),
      }),
    );
  } finally {
    await dataSource.destroy();
  }
}

try {
  await main();
} catch {
  console.error(
    'User-name maintenance failed. Check the input format, account versions, migration stage, and database access. No personal data is printed.',
  );
  process.exitCode = 1;
}
