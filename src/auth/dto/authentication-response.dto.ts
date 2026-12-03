import { ALLOWED_ROLES_BY_CAPABILITY } from '../../authorization/capability-roles.js';
import {
  Capability,
  type Capability as CapabilityType,
} from '../../authorization/capability.js';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { isMfaAuthentication } from '../authentication-method.js';
import type { AuthPrincipal } from '../auth.types.js';

export class ImpersonationContextResponseDto {
  @ApiProperty({ type: String, format: 'uuid' }) sessionUuid: string;
  @ApiProperty({ type: 'integer', minimum: 1 }) actorUserId: number;
  @ApiProperty({ type: String, format: 'email' }) actorEmail: string;
  @ApiProperty({ type: 'integer', minimum: 1 }) targetUserId: number;
  @ApiProperty({ type: String, format: 'email' }) targetEmail: string;
  @ApiProperty({ type: String, format: 'date-time' }) expiresAt: string;
  @ApiProperty({
    type: Boolean,
    description:
      'Режим уже завершился; разрешено только явное возвращение в собственный аккаунт.',
  })
  ended: boolean;
}

export class AuthRoleResponseDto {
  @ApiProperty({ type: Number, minimum: 1 })
  roleId: number;

  @ApiProperty({ type: String, example: 'administrator' })
  code: string;

  @ApiProperty({ type: String, example: 'Administrator' })
  name: string;
}

export class AuthPrincipalResponseDto {
  @ApiPropertyOptional({ type: [String], enum: Object.values(Capability) })
  capabilities?: CapabilityType[];
  @ApiPropertyOptional({ type: ImpersonationContextResponseDto })
  impersonation?: ImpersonationContextResponseDto;
  @ApiProperty({ type: Number, minimum: 1 })
  userId: number;

  @ApiProperty({
    type: String,
    format: 'email',
    example: 'administrator@example.com',
  })
  email: string;

  @ApiProperty({ type: AuthRoleResponseDto })
  role: AuthRoleResponseDto;

  @ApiProperty({ type: String, format: 'uuid' })
  sessionUuid: string;

  @ApiProperty({
    type: Boolean,
    description:
      'Показывает, ограничена ли текущая сессия обязательной настройкой TOTP.',
  })
  mfaEnrollmentRequired: boolean;
}

export class AuthenticationResponseDto {
  @ApiProperty({ type: AuthPrincipalResponseDto })
  user: AuthPrincipalResponseDto;
}

export function authenticationResponse(
  user: AuthPrincipal,
): AuthenticationResponseDto {
  return {
    user: {
      capabilities: !isMfaAuthentication(user.authenticationMethods)
        ? []
        : (Object.keys(ALLOWED_ROLES_BY_CAPABILITY) as CapabilityType[]).filter(
            (capability) =>
              ALLOWED_ROLES_BY_CAPABILITY[capability].includes(user.role.code),
          ),
      userId: user.userId,
      email: user.email,
      role: user.role,
      sessionUuid: user.sessionUuid,
      mfaEnrollmentRequired: user.mfaEnrollmentRequired,
      ...(user.impersonation ? { impersonation: user.impersonation } : {}),
    },
  };
}
