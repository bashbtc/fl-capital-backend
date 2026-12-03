import { Transform } from 'class-transformer';
import { IsEmail, IsIn, IsString, MaxLength, MinLength } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';
import { ROLE_CODES, type RoleCode } from '../../authorization/role-code.js';
import { normalizeUserName } from '../user-profile.js';

export class CreateUserDto {
  @ApiProperty({ type: String, minLength: 1, maxLength: 80, example: 'Анна' })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? normalizeUserName(value) : value,
  )
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  firstName: string;

  @ApiProperty({
    type: String,
    minLength: 1,
    maxLength: 80,
    example: 'Сергеевна',
  })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? normalizeUserName(value) : value,
  )
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  middleName: string;

  @ApiProperty({
    type: String,
    minLength: 1,
    maxLength: 80,
    example: 'Миронова',
  })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? normalizeUserName(value) : value,
  )
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  lastName: string;

  @ApiProperty({
    type: String,
    format: 'email',
    maxLength: 320,
    example: 'new.user@example.com',
  })
  @IsEmail()
  @MaxLength(320)
  email: string;

  @ApiProperty({
    type: String,
    enum: ROLE_CODES,
    example: 'user',
  })
  @IsIn(ROLE_CODES)
  roleCode: RoleCode;
}
