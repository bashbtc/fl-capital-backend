import { Matches } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class TotpCodeDto {
  @ApiProperty({ type: String, pattern: '^\\d{6}$', writeOnly: true })
  @Matches(/^\d{6}$/)
  code: string;
}
