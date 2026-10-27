import { MfaAuthenticatorEntity } from '../auth/entity/mfa-authenticator.entity.js';
import { MfaFailureEntity } from '../auth/entity/mfa-failure.entity.js';
import { RefreshTokenFamilyEntity } from '../auth/entity/refresh-token-family.entity.js';
import { RefreshTokenEntity } from '../auth/entity/refresh-token.entity.js';
import { LoginSessionActivityEntity } from '../sessions/entity/login-session-activity.entity.js';
import { LoginSessionEntity } from '../sessions/entity/login-session.entity.js';
import { RoleEntity } from '../users/entity/role.entity.js';
import { UserEntity } from '../users/entity/user.entity.js';

export const APPLICATION_ENTITIES = [
  RoleEntity,
  UserEntity,
  RefreshTokenFamilyEntity,
  RefreshTokenEntity,
  LoginSessionEntity,
  LoginSessionActivityEntity,
  MfaAuthenticatorEntity,
  MfaFailureEntity,
] as const;
