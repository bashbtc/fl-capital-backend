import { ApiProperty } from '@nestjs/swagger';
import { ROLE_CODES, type RoleCode } from '../../authorization/role-code.js';
import {
  USER_MFA_STATES,
  USER_PUBLIC_STATUSES,
  type UserMfaState,
  type UserPublicStatus,
} from './list-users-query.dto.js';

export class UserAdministrationResponseDto {
  @ApiProperty({ type: 'integer', minimum: 1 })
  userId: number;

  @ApiProperty({ type: String, minLength: 1, maxLength: 80 })
  firstName: string;

  @ApiProperty({ type: String, minLength: 1, maxLength: 80 })
  middleName: string;

  @ApiProperty({ type: String, minLength: 1, maxLength: 80 })
  lastName: string;

  @ApiProperty({ type: String, format: 'email' })
  email: string;

  @ApiProperty({ type: String, enum: ROLE_CODES })
  role: RoleCode;

  @ApiProperty({ type: String, enum: USER_PUBLIC_STATUSES })
  status: UserPublicStatus;

  @ApiProperty({ type: String, enum: USER_MFA_STATES })
  mfaState: UserMfaState;

  @ApiProperty({ type: Boolean })
  mustChangePassword: boolean;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  lastSignedInAt: Date | null;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt: Date;

  @ApiProperty({ type: String, format: 'date-time' })
  updatedAt: Date;
}

export class UserPageResponseDto {
  @ApiProperty({ type: UserAdministrationResponseDto, isArray: true })
  items: UserAdministrationResponseDto[];

  @ApiProperty({ type: Number, minimum: 1 })
  page: number;

  @ApiProperty({ type: Number, minimum: 1, maximum: 100 })
  pageSize: number;

  @ApiProperty({ type: Number, minimum: 0 })
  total: number;

  @ApiProperty({ type: Number, minimum: 1 })
  pages: number;
}

export class UserProvisioningResponseDto {
  @ApiProperty({ type: UserAdministrationResponseDto })
  user: UserAdministrationResponseDto;

  @ApiProperty({
    type: String,
    description: 'Временный пароль, показываемый администратору один раз.',
    readOnly: true,
  })
  temporaryPassword: string;

  @ApiProperty({ type: String, format: 'date-time' })
  temporaryPasswordExpiresAt: Date;
}

export class PasswordResetResponseDto {
  @ApiProperty({ type: 'integer', minimum: 1 })
  userId: number;

  @ApiProperty({ type: String, readOnly: true })
  temporaryPassword: string;

  @ApiProperty({ type: String, format: 'date-time' })
  temporaryPasswordExpiresAt: Date;
}
