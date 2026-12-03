import type { JwtClaims } from '@nestjs/authentication';
import type { AuthenticationMethod } from './authentication-method.js';
import type { RoleCode } from '../authorization/role-code.js';
import type { ImpersonationContext } from '../impersonation/impersonation.js';

export interface AuthPrincipal {
  userId: number;
  email: string;
  role: {
    roleId: number;
    code: RoleCode;
    name: string;
  };
  sessionUuid: string;
  authenticationMethods: readonly AuthenticationMethod[];
  mfaEnrollmentRequired: boolean;
  impersonation?: ImpersonationContext;
}

export interface AuthSessionClaims extends JwtClaims {
  sub: string;
  sid: string;
  ver: number;
  amr: AuthenticationMethod[];
}

declare module '@nestjs/authentication' {
  interface AuthenticationTypes {
    user: AuthPrincipal;
    session: AuthSessionClaims;
  }
}
