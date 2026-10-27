export const Capability = {
  UserProvision: 'user.provision',
  UserResetPassword: 'user.reset-password',
  UserResetMfa: 'user.reset-mfa',
} as const;

export type Capability = (typeof Capability)[keyof typeof Capability];

const CAPABILITIES = Object.values(Capability) as readonly Capability[];

export function isCapability(value: unknown): value is Capability {
  return (
    typeof value === 'string' && CAPABILITIES.includes(value as Capability)
  );
}
