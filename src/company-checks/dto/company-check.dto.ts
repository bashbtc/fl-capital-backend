import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsUUID, Max, Min } from 'class-validator';
import {
  COMPANY_CHECK_STATES,
  COMPANY_REQUEST_STATES,
  FOCUS_FAILURES,
  FOCUS_METHODS,
  type CompanyCheckState,
  type CompanyRequestState,
  type FocusExchange,
  type FocusFailure,
  type FocusMethod,
} from '../company-checks.types.js';

export class StartCompanyCheckDto {
  @ApiProperty({ type: 'integer', minimum: 1, maximum: 2147483647 })
  @IsInt()
  @Min(1)
  @Max(2147483647)
  customerVersion: number;

  @ApiProperty({ type: String, format: 'uuid' }) @IsUUID() requestId: string;
}

export class CompanyCheckPageQueryDto {
  @ApiPropertyOptional({ type: 'integer', minimum: 1, maximum: 2147483647 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(2147483647)
  cursor?: number;
  @ApiPropertyOptional({
    type: 'integer',
    minimum: 1,
    maximum: 50,
    default: 20,
  })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  limit = 20;
}

export class CompanyMethodDto {
  @ApiProperty({ type: String, enum: FOCUS_METHODS }) method: FocusMethod;
  @ApiProperty({ type: String, enum: COMPANY_REQUEST_STATES })
  state: CompanyRequestState;
  @ApiProperty({ type: 'integer' }) attempt: number;
  @ApiProperty({
    type: String,
    enum: [...FOCUS_FAILURES, null],
    nullable: true,
  })
  failure: FocusFailure | null;
}

export class CompanyCheckDto {
  @ApiProperty({ type: 'integer' }) checkId: number;
  @ApiProperty({ type: 'integer' }) customerVersion: number;
  @ApiProperty({ type: 'integer' }) createdBy: number;
  @ApiProperty({ type: String, nullable: true }) author: string | null;
  @ApiProperty({ type: String, format: 'date-time' }) createdAt: string;
  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  startedAt: string | null;
  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  completedAt: string | null;
  @ApiProperty({ type: String, enum: COMPANY_CHECK_STATES })
  state: CompanyCheckState;
  @ApiProperty({
    type: String,
    enum: [...FOCUS_FAILURES, null],
    nullable: true,
  })
  failure: FocusFailure | null;
  @ApiProperty({ type: Boolean }) isCurrent: boolean;
  @ApiProperty({ type: Boolean }) hasReport: boolean;
  @ApiProperty({ type: [CompanyMethodDto] }) methods: CompanyMethodDto[];
}

export class CompanyChecksPageDto {
  @ApiProperty({ type: Boolean }) enabled: boolean;
  @ApiProperty({ type: Boolean }) applicable: boolean;
  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  nextProviderRequestAt: string | null;
  @ApiProperty({ type: [CompanyCheckDto] }) items: CompanyCheckDto[];
  @ApiProperty({ type: 'integer', nullable: true }) nextCursor: number | null;
}

export class CompanyCallDto extends CompanyMethodDto {
  @ApiProperty({ type: 'integer' }) requestId: number;
  @ApiProperty({ type: 'integer', nullable: true }) retryOfRequestId:
    number | null;
  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  receivedAt: string | null;
  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  observedAt: string | null;
  @ApiProperty({ type: 'integer', nullable: true }) status: number | null;
  @ApiProperty({ type: Boolean }) truncated: boolean;
  @ApiProperty({ type: Boolean }) acceptedForReport: boolean;
}

export class CompanyCallsPageDto {
  @ApiProperty({ type: [CompanyCallDto] }) items: CompanyCallDto[];
  @ApiProperty({ type: 'integer', nullable: true }) nextCursor: number | null;
}

export class CompanyCallRevealDto extends CompanyCallDto {
  @ApiProperty({
    type: String,
    nullable: true,
    enum: ['application/json', 'text/html', 'text/plain', 'other', null],
  })
  contentType: FocusExchange['contentType'];
  @ApiProperty({
    type: String,
    nullable: true,
    description: 'Очищенный от секретов ответ, отображается как обычный текст.',
  })
  body: string | null;
}

export class CompanySnapshotDto {
  @ApiProperty({ type: String }) inn: string;
  @ApiProperty({ type: String }) ogrn: string;
  @ApiProperty({ type: String, nullable: true }) kpp: string | null;
  @ApiProperty({ type: String }) companyName: string;
  @ApiProperty({ type: String, nullable: true }) shortName: string | null;
  @ApiProperty({ type: String, nullable: true }) legalAddress: string | null;
}
class CompanyComparisonDto {
  @ApiProperty({
    type: String,
    enum: ['inn', 'ogrn', 'kpp', 'companyName', 'shortName', 'legalAddress'],
  })
  field: 'inn' | 'ogrn' | 'kpp' | 'companyName' | 'shortName' | 'legalAddress';
  @ApiProperty({ type: String, nullable: true }) registryValue: string | null;
  @ApiProperty({ type: String, enum: ['matches', 'differs', 'unavailable'] })
  status: 'matches' | 'differs' | 'unavailable';
}
class CompanyFactDto {
  @ApiProperty({ type: String }) name: string;
  @ApiProperty({ type: String }) value: string;
}
class CompanyMarkerDto {
  @ApiProperty({ type: String }) name: string;
  @ApiProperty({
    type: Object,
    nullable: true,
    oneOf: [{ type: 'string' }, { type: 'boolean' }],
  })
  value: boolean | string | null;
  @ApiProperty({ type: Boolean, nullable: true }) isActual: boolean | null;
}
class CompanyReportSectionDto {
  @ApiProperty({ type: String, enum: FOCUS_METHODS }) method: FocusMethod;
  @ApiProperty({ type: [CompanyFactDto] }) facts: CompanyFactDto[];
  @ApiProperty({ type: [CompanyComparisonDto] })
  comparisons: CompanyComparisonDto[];
  @ApiProperty({ type: [CompanyMarkerDto] }) markers: CompanyMarkerDto[];
}
export class CompanyCheckRevealDto {
  @ApiProperty({ type: 'integer' }) schemaVersion: number;
  @ApiProperty({ type: CompanyCheckDto }) check: CompanyCheckDto;
  @ApiProperty({ type: CompanySnapshotDto }) snapshot: CompanySnapshotDto;
  @ApiProperty({ type: [CompanyReportSectionDto] })
  sections: CompanyReportSectionDto[];
}
