import { ApiProperty } from '@nestjs/swagger';
import { SessionResponseDto } from '../../sessions/dto/session-response.dto.js';
import {
  SESSION_REVOKE_REASONS,
  type SessionRevokeReason,
} from '../../sessions/session-revoke-reason.js';

export class UserSessionResponseDto extends SessionResponseDto {
  @ApiProperty({ enum: ['active', 'ended'] })
  state: 'active' | 'ended';

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  revokedAt: Date | null;

  @ApiProperty({
    type: String,
    enum: [...SESSION_REVOKE_REASONS, null],
    nullable: true,
  })
  revokeReason: SessionRevokeReason | null;
}

export class UserSessionPageResponseDto {
  @ApiProperty({ type: UserSessionResponseDto, isArray: true })
  items: UserSessionResponseDto[];

  @ApiProperty({ type: Number, minimum: 1 })
  page: number;

  @ApiProperty({ type: Number, minimum: 1, maximum: 100 })
  pageSize: number;

  @ApiProperty({ type: Number, minimum: 0 })
  total: number;

  @ApiProperty({ type: Number, minimum: 1 })
  pages: number;
}
