import { ApiProperty } from '@nestjs/swagger';

export class AuthRoleResponseDto {
  @ApiProperty({ type: Number, minimum: 1 })
  roleId: number;

  @ApiProperty({ type: String, example: 'administrator' })
  code: string;

  @ApiProperty({ type: String, example: 'Administrator' })
  name: string;
}

export class AuthPrincipalResponseDto {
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
