import { Policy } from '@nestjs/authorization';
import {
  isCanonicalAuthenticationMethods,
  isMfaAuthentication,
  isPasswordOnlyAuthentication,
} from '../../auth/authentication-method.js';
import type { AuthPrincipal } from '../../auth/auth.types.js';

@Policy()
export class SessionPolicy {
  sessionIdentity(user: AuthPrincipal | null): boolean {
    return isCanonicalAuthenticationMethods(user?.authenticationMethods);
  }

  mfaEnrollment(user: AuthPrincipal | null): boolean {
    return isPasswordOnlyAuthentication(user?.authenticationMethods);
  }

  authenticated(user: AuthPrincipal | null): boolean {
    return isMfaAuthentication(user?.authenticationMethods);
  }
}
