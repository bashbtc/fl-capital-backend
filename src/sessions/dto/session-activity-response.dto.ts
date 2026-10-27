import { ApiProperty } from '@nestjs/swagger';
import {
  LOGIN_SESSION_ACTIVITY_TYPES,
  type LoginSessionActivityType,
} from '../login-session-activity-type.js';
import {
  SessionClientResponseDto,
  SessionLocationResponseDto,
} from './session-response.dto.js';

export class SessionActivityResponseDto {
  @ApiProperty({ type: Number, minimum: 1 })
  id: number;

  @ApiProperty({ type: String, format: 'date-time' })
  occurredAt: Date;

  @ApiProperty({ type: String, enum: LOGIN_SESSION_ACTIVITY_TYPES })
  activityType: LoginSessionActivityType;

  @ApiProperty({ type: String, nullable: true })
  ipAddress: string | null;

  @ApiProperty({ type: SessionLocationResponseDto })
  location: SessionLocationResponseDto;

  @ApiProperty({ type: SessionClientResponseDto })
  client: SessionClientResponseDto;
}

export class SessionActivityPageResponseDto {
  @ApiProperty({ type: SessionActivityResponseDto, isArray: true })
  items: SessionActivityResponseDto[];

  @ApiProperty({ type: String, nullable: true })
  nextCursor: string | null;
}
