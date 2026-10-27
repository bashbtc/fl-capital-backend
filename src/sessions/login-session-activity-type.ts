export const LOGIN_SESSION_ACTIVITY_TYPES = [
  'sign_in',
  'access',
  'refresh',
] as const;

export type LoginSessionActivityType =
  (typeof LOGIN_SESSION_ACTIVITY_TYPES)[number];
