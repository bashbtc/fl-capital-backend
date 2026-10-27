import {
  IsEmail,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class SignInDto {
  @ApiProperty({
    type: String,
    format: 'email',
    maxLength: 320,
    example: 'administrator@example.com',
  })
  @IsEmail()
  @MaxLength(320)
  email: string;

  @ApiProperty({ type: String, maxLength: 4_096, writeOnly: true })
  @IsString()
  @MaxLength(4_096)
  password: string;

  @ApiPropertyOptional({
    type: String,
    pattern: '^\\d{6}$',
    writeOnly: true,
  })
  @IsOptional()
  @Matches(/^\d{6}$/)
  totpCode?: string;
}
