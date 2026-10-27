export const SESSION_REVOKE_REASONS = [
  'user_sign_out',
  'sign_out_all',
  'password_change',
  'password_reset',
  'mfa_change',
  'account_disabled',
  'refresh_reuse',
  'token_revoked',
] as const;

export type SessionRevokeReason = (typeof SESSION_REVOKE_REASONS)[number];
