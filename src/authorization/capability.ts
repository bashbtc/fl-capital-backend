export const Capability = {
  CustomerHistoryRead: 'customer.history.read',
  CustomerHistoryReveal: 'customer.history.reveal',
  CustomerOwnershipRead: 'customer.ownership.read',
  CustomerOwnershipReveal: 'customer.ownership.reveal',
  CustomerOwnershipWrite: 'customer.ownership.write',
  CustomerRead: 'customer.read',
  CustomerWrite: 'customer.write',
  CustomerPiiRead: 'customer.pii.read',
  CustomerPiiWrite: 'customer.pii.write',
  CustomerReview: 'customer.review',
  CustomerDocumentRead: 'customer.document.read',
  CustomerDocumentWrite: 'customer.document.write',

  UserProvision: 'user.provision',
  UserRead: 'user.read',
  UserUpdate: 'user.update',
  UserAssignAdministrator: 'user.assign-administrator',
  UserBlock: 'user.block',
  UserResetPassword: 'user.reset-password',
  UserResetMfa: 'user.reset-mfa',
  UserSessionRead: 'user.session.read',
  UserSessionRevoke: 'user.session.revoke',
  UserImpersonate: 'user.impersonate',
} as const;

export type Capability = (typeof Capability)[keyof typeof Capability];

const CAPABILITIES = Object.values(Capability) as readonly Capability[];

export function isCapability(value: unknown): value is Capability {
  return (
    typeof value === 'string' && CAPABILITIES.includes(value as Capability)
  );
}
