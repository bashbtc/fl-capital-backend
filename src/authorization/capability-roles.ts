import { Capability, type Capability as CapabilityType } from './capability.js';
import { RoleCode, type RoleCode as RoleCodeType } from './role-code.js';

export const ALLOWED_ROLES_BY_CAPABILITY: Readonly<
  Record<CapabilityType, readonly RoleCodeType[]>
> = {
  [Capability.UserProvision]: [RoleCode.Administrator],
  [Capability.UserResetPassword]: [RoleCode.Administrator],
  [Capability.UserResetMfa]: [RoleCode.Administrator],
};
