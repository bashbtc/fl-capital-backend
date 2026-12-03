import { Capability, type Capability as CapabilityType } from './capability.js';
import { RoleCode, type RoleCode as RoleCodeType } from './role-code.js';

export const ALLOWED_ROLES_BY_CAPABILITY: Readonly<
  Record<CapabilityType, readonly RoleCodeType[]>
> = {
  [Capability.CustomerHistoryRead]: [RoleCode.Administrator],
  [Capability.CustomerHistoryReveal]: [RoleCode.Administrator],
  [Capability.CustomerOwnershipRead]: [RoleCode.Administrator],
  [Capability.CustomerOwnershipReveal]: [RoleCode.Administrator],
  [Capability.CustomerOwnershipWrite]: [RoleCode.Administrator],
  [Capability.CustomerRead]: [RoleCode.Administrator],
  [Capability.CustomerWrite]: [RoleCode.Administrator],
  [Capability.CustomerPiiRead]: [RoleCode.Administrator],
  [Capability.CustomerPiiWrite]: [RoleCode.Administrator],
  [Capability.CustomerReview]: [RoleCode.Administrator],
  [Capability.CustomerDocumentRead]: [RoleCode.Administrator],
  [Capability.CustomerDocumentWrite]: [RoleCode.Administrator],
  [Capability.UserProvision]: [RoleCode.Administrator],
  [Capability.UserRead]: [RoleCode.Administrator],
  [Capability.UserUpdate]: [RoleCode.Administrator],
  [Capability.UserAssignAdministrator]: [RoleCode.Administrator],
  [Capability.UserBlock]: [RoleCode.Administrator],
  [Capability.UserResetPassword]: [RoleCode.Administrator],
  [Capability.UserResetMfa]: [RoleCode.Administrator],
  [Capability.UserSessionRead]: [RoleCode.Administrator],
  [Capability.UserSessionRevoke]: [RoleCode.Administrator],
  [Capability.UserImpersonate]: [RoleCode.Administrator],
};
