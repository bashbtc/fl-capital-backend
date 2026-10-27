export const ROLE_CODES = ['administrator', 'user'] as const;

export type RoleCode = (typeof ROLE_CODES)[number];

export const RoleCode = {
  Administrator: 'administrator',
  User: 'user',
} as const satisfies Record<string, RoleCode>;

export function isRoleCode(value: unknown): value is RoleCode {
  return typeof value === 'string' && ROLE_CODES.includes(value as RoleCode);
}
