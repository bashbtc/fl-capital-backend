export interface UserProfile {
  firstName: string;
  middleName: string;
  lastName: string;
}

export function normalizeUserName(value: string): string {
  return value.trim().normalize('NFKC').replace(/\s+/gu, ' ');
}

export function normalizeUserProfile(profile: UserProfile): UserProfile {
  return {
    firstName: normalizeUserName(profile.firstName),
    middleName: normalizeUserName(profile.middleName),
    lastName: normalizeUserName(profile.lastName),
  };
}

export interface VerifiedUserNames extends UserProfile {
  userId: number;
  expectedUpdatedAt: string;
}

export function parseVerifiedUserNames(input: unknown): VerifiedUserNames[] {
  const invalid = () =>
    new Error(
      'Expected 1–1000 unique user IDs, version timestamps, and verified names of 1–80 characters.',
    );
  if (!Array.isArray(input) || input.length === 0 || input.length > 1000)
    throw invalid();
  const ids = new Set<number>();
  return input.map((value: unknown) => {
    if (!value || typeof value !== 'object') throw invalid();
    const row = value as Record<string, unknown>;
    if (
      typeof row.userId !== 'number' ||
      !Number.isSafeInteger(row.userId) ||
      row.userId < 1 ||
      row.userId > 2_147_483_647 ||
      ids.has(row.userId)
    )
      throw invalid();
    if (
      typeof row.expectedUpdatedAt !== 'string' ||
      !/^\d{4}-\d\d-\d\dT.*(?:Z|[+-]\d\d:\d\d)$/u.test(row.expectedUpdatedAt) ||
      !Number.isFinite(Date.parse(row.expectedUpdatedAt))
    )
      throw invalid();
    for (const key of ['firstName', 'middleName', 'lastName'])
      if (typeof row[key] !== 'string') throw invalid();
    const profile = normalizeUserProfile(row as unknown as UserProfile);
    if (Object.values(profile).some((name) => !name || [...name].length > 80))
      throw invalid();
    ids.add(row.userId);
    return {
      userId: row.userId,
      expectedUpdatedAt: row.expectedUpdatedAt,
      ...profile,
    };
  });
}
