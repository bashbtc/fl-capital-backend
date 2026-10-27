export const AUTHENTICATION_METHODS = ['pwd', 'mfa'] as const;

export type AuthenticationMethod = (typeof AUTHENTICATION_METHODS)[number];

export function isCanonicalAuthenticationMethods(
  value: unknown,
): value is AuthenticationMethod[] {
  return (
    Array.isArray(value) &&
    (value.length === 1
      ? value[0] === 'pwd'
      : value.length === 2 && value[0] === 'pwd' && value[1] === 'mfa')
  );
}

export function isPasswordOnlyAuthentication(value: unknown): value is ['pwd'] {
  return (
    isCanonicalAuthenticationMethods(value) &&
    value.length === 1 &&
    value[0] === 'pwd'
  );
}

export function isMfaAuthentication(value: unknown): value is ['pwd', 'mfa'] {
  return (
    isCanonicalAuthenticationMethods(value) &&
    value.length === 2 &&
    value[0] === 'pwd' &&
    value[1] === 'mfa'
  );
}

export function authenticationMethodsMatch(
  left: unknown,
  right: unknown,
): boolean {
  return (
    isCanonicalAuthenticationMethods(left) &&
    isCanonicalAuthenticationMethods(right) &&
    left.length === right.length &&
    left.every((method, index) => method === right[index])
  );
}
