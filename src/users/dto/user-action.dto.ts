import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, type TransformFnParams } from 'class-transformer';
import {
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
  NotContains,
} from 'class-validator';

export class UserActionReasonDto {
  @Transform(({ value }: TransformFnParams) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @ApiProperty({ type: String, minLength: 8, maxLength: 500 })
  @IsString()
  @NotContains('\0')
  @MinLength(8)
  @MaxLength(500)
  reason: string;
}

export class OptionalUserActionReasonDto {
  @Transform(({ value }: TransformFnParams) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @ApiPropertyOptional({ type: String, minLength: 8, maxLength: 500 })
  @IsOptional()
  @IsString()
  @NotContains('\0')
  @MinLength(8)
  @MaxLength(500)
  reason?: string;
}
