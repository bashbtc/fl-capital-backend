import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, Max, Min } from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';
import type { AdministratorSessionState } from '../../sessions/repository/session.repository.js';

const ADMINISTRATOR_SESSION_STATES = ['all', 'active', 'ended'] as const;

export class ListUserSessionsQueryDto {
  @ApiPropertyOptional({
    enum: ADMINISTRATOR_SESSION_STATES,
    default: 'all',
  })
  @IsOptional()
  @IsIn(ADMINISTRATOR_SESSION_STATES)
  state: AdministratorSessionState = 'all';

  @ApiPropertyOptional({ type: Number, minimum: 1, default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page = 1;

  @ApiPropertyOptional({ type: Number, minimum: 1, maximum: 100, default: 20 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize = 20;
}
