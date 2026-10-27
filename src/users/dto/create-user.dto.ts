import { IsEmail, IsIn, MaxLength } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';
import { ROLE_CODES, type RoleCode } from '../../authorization/role-code.js';

export class CreateUserDto {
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
