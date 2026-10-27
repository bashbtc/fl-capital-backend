import { IsString, MaxLength, MinLength } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class ChangePasswordDto {
  @ApiProperty({ type: String, maxLength: 4_096, writeOnly: true })
  @IsString()
  @MaxLength(4_096)
  currentPassword: string;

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
