import { Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { ROLE_CODES, type RoleCode } from '../../authorization/role-code.js';

export const USER_PUBLIC_STATUSES = ['active', 'blocked'] as const;
export type UserPublicStatus = (typeof USER_PUBLIC_STATUSES)[number];

export const USER_MFA_STATES = ['enrolled', 'enrollment_required'] as const;
export type UserMfaState = (typeof USER_MFA_STATES)[number];

export const USER_SORT_FIELDS = [
  'name',
  'role',
  'status',
  'mfa',
  'lastSignIn',
  'userId',
] as const;
export type UserSortField = (typeof USER_SORT_FIELDS)[number];

export const SORT_DIRECTIONS = ['asc', 'desc'] as const;
export type SortDirection = (typeof SORT_DIRECTIONS)[number];

export class ListUsersQueryDto {
  @ApiPropertyOptional({ type: String, maxLength: 200 })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  q = '';

  @ApiPropertyOptional({ enum: ROLE_CODES })
  @IsOptional()
  @IsIn(ROLE_CODES)
  role?: RoleCode;

  @ApiPropertyOptional({ enum: USER_PUBLIC_STATUSES })
  @IsOptional()
  @IsIn(USER_PUBLIC_STATUSES)
  status?: UserPublicStatus;

  @ApiPropertyOptional({ enum: USER_MFA_STATES })
  @IsOptional()
  @IsIn(USER_MFA_STATES)
  mfaState?: UserMfaState;

  @ApiPropertyOptional({ enum: USER_SORT_FIELDS, default: 'name' })
  @IsOptional()
  @IsIn(USER_SORT_FIELDS)
  sort: UserSortField = 'name';

  @ApiPropertyOptional({ enum: SORT_DIRECTIONS, default: 'asc' })
  @IsOptional()
  @IsIn(SORT_DIRECTIONS)
  direction: SortDirection = 'asc';

  @ApiPropertyOptional({ type: Number, minimum: 1, default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page = 1;

  @ApiPropertyOptional({ type: Number, minimum: 1, maximum: 100, default: 20 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize = 20;
}
