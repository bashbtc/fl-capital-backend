import { IsEmail, IsString, MaxLength, MinLength } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class CompletePasswordDto {
  @ApiProperty({
    type: String,
    format: 'email',
    maxLength: 320,
    example: 'new.user@example.com',
  })
  @IsEmail()
  @MaxLength(320)
  email: string;

  @ApiProperty({ type: String, maxLength: 4_096, writeOnly: true })
  @IsString()
  @MaxLength(4_096)
  temporaryPassword: string;

  @ApiProperty({
    type: String,
    minLength: 12,
    maxLength: 4_096,
    writeOnly: true,
  })
  @IsString()
  @MinLength(12)
  @MaxLength(4_096)
  newPassword: string;
}
