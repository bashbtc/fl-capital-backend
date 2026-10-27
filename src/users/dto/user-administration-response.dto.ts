import { ApiProperty } from '@nestjs/swagger';

export class ProvisionedUserResponseDto {
  @ApiProperty({ type: Number, minimum: 1 })
  userId: number;

  @ApiProperty({
    type: String,
    format: 'email',
    example: 'new.user@example.com',
  })
  email: string;

  @ApiProperty({ type: String, example: 'user' })
  role: string;

  @ApiProperty({ type: Boolean, example: true })
  mustChangePassword: boolean;

  @ApiProperty({ type: String, format: 'date-time' })
  temporaryPasswordExpiresAt: Date;
}

export class UserProvisioningResponseDto {
  @ApiProperty({ type: ProvisionedUserResponseDto })
  user: ProvisionedUserResponseDto;

  @ApiProperty({
    type: String,
    description:
      'Случайный временный пароль, который показывается администратору один раз.',
    readOnly: true,
  })
  temporaryPassword: string;
}

export class PasswordResetResponseDto {
  @ApiProperty({ type: Number, minimum: 1 })
  userId: number;

  @ApiProperty({
    type: String,
    description:
      'Случайный временный пароль, который показывается администратору один раз.',
    readOnly: true,
  })
  temporaryPassword: string;

  @ApiProperty({ type: String, format: 'date-time' })
  temporaryPasswordExpiresAt: Date;
}
