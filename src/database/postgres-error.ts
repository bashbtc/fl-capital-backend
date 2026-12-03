import { QueryFailedError } from 'typeorm';
import { ApplicationError } from '../errors/application-error.js';

interface PostgresFailure {
  readonly code: string;
  readonly constraint?: string;
}
export function postgresFailure(error: unknown): PostgresFailure | undefined {
  const value: unknown =
    error instanceof QueryFailedError ? error.driverError : error;
  if (
    !value ||
    typeof value !== 'object' ||
    !('code' in value) ||
    typeof value.code !== 'string'
  )
    return;
  return {
    code: value.code,
    ...('constraint' in value && typeof value.constraint === 'string'
      ? { constraint: value.constraint }
      : {}),
  };
}

export function isDatabaseUnavailable(error: unknown): boolean {
  const failure = postgresFailure(error);
  return (
    !!failure &&
    (/^08[0-9A-Z]{3}$/u.test(failure.code) ||
      [
        '53300',
        '57P01',
        '57P02',
        '57P03',
        'ECONNREFUSED',
        'ECONNRESET',
        'ETIMEDOUT',
        'EPIPE',
      ].includes(failure.code))
  );
}

/** Each caller supplies only the constraints owned by that persistence operation. */
export async function persistWithConstraints<T>(
  work: () => Promise<T>,
  conflicts: Readonly<Record<string, () => ApplicationError>>,
): Promise<T> {
  try {
    return await work();
  } catch (error) {
    const failure = postgresFailure(error);
    if (
      failure?.code === '23505' &&
      failure.constraint &&
      Object.hasOwn(conflicts, failure.constraint)
    )
      throw conflicts[failure.constraint]!();
    throw error;
  }
}
