import { ApiProperty } from '@nestjs/swagger';
import { IsInt, IsUUID, Min, Equals, IsBoolean } from 'class-validator';
import {
  KYC_STATES,
  KYC_FIELDS,
  KYC_CHECK_CODES,
  KYC_CHECK_STATUSES,
  type KycState,
  type KycField,
  type KycCheckStatus,
} from '../kyc.types.js';

export class StartKycDto {
  @ApiProperty({ type: Number, minimum: 1 }) @IsInt() @Min(1) version: number;
  @ApiProperty({ type: Number, minimum: 1 }) @IsInt() @Min(1) personId: number;
  @ApiProperty({ type: Number, minimum: 1 })
  @IsInt()
  @Min(1)
  identityDocumentId: number;
  @ApiProperty({ type: String, format: 'uuid' }) @IsUUID() fileId: string;
}
export class ResolveKycDto {
  @ApiProperty({
    type: Boolean,
    enum: [true],
    description:
      'Администратор подтверждает разбор неизвестного исхода отправки перед разрешением новой попытки.',
  })
  @IsBoolean()
  @Equals(true)
  acknowledged: boolean;
}
export class KycSignalDto {
  @ApiProperty({ enum: KYC_CHECK_CODES })
  code: (typeof KYC_CHECK_CODES)[number];
  @ApiProperty({ enum: KYC_CHECK_STATUSES }) status: KycCheckStatus;
}
export class KycComparisonDto {
  @ApiProperty({ enum: KYC_FIELDS }) field: KycField;
  @ApiProperty({ enum: ['matches', 'differs', 'missing'] }) status:
    'matches' | 'differs' | 'missing';
}
export class KycCheckDto {
  @ApiProperty({ type: String, format: 'uuid' }) checkId: string;
  @ApiProperty({ type: Number }) customerId: number;
  @ApiProperty({ type: Number }) personId: number;
  @ApiProperty({ type: Number }) identityDocumentId: number;
  @ApiProperty({ type: String, format: 'uuid' }) fileId: string;
  @ApiProperty({ type: String, nullable: true }) fileName: string | null;
  @ApiProperty({ enum: KYC_STATES }) state: KycState;
  @ApiProperty({ type: Boolean }) stale: boolean;
  @ApiProperty({ type: Number }) createdBy: number;
  @ApiProperty({ type: String, format: 'date-time' }) createdAt: string;
  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  completedAt: string | null;
  @ApiProperty({ type: String, nullable: true }) errorCode: string | null;
  @ApiProperty({ type: [KycSignalDto] }) checks: KycSignalDto[];
  @ApiProperty({ type: [KycComparisonDto] }) comparisons: KycComparisonDto[];
}
export class KycPageDto {
  @ApiProperty({ type: Boolean }) enabled: boolean;
  @ApiProperty({ type: [KycCheckDto] }) items: KycCheckDto[];
  @ApiProperty({ type: String, nullable: true }) nextCursor: string | null;
}
export class KycExchangeDto {
  @ApiProperty({ type: String, format: 'uuid' }) exchangeId: string;
  @ApiProperty({ enum: ['submit', 'result'] }) operation: 'submit' | 'result';
  @ApiProperty({ type: Number, nullable: true }) responseStatus: number | null;
  @ApiProperty({ type: String, nullable: true }) errorCode: string | null;
  @ApiProperty({ type: Boolean }) truncated: boolean;
  @ApiProperty({ type: String, format: 'date-time' }) receivedAt: string;
}
export class KycExchangePageDto {
  @ApiProperty({ type: [KycExchangeDto] }) items: KycExchangeDto[];
  @ApiProperty({ type: String, nullable: true }) nextCursor: string | null;
}
export class KycExchangeRevealDto extends KycExchangeDto {
  @ApiProperty({
    type: String,
    nullable: true,
    description:
      'Исходный ответ провайдера в пределах лимита размера; ключи доступа удалены. Может содержать паспортные данные.',
  })
  responseBody: string | null;
}
export class KycFieldValueDto extends KycComparisonDto {
  @ApiProperty({ type: String, nullable: true }) entered: string | null;
  @ApiProperty({ type: String, nullable: true }) recognized: string | null;
}
export class KycReportDto {
  @ApiProperty({ type: String, nullable: true }) fraudDescription:
    string | null;
  @ApiProperty({ type: [KycSignalDto] }) checks: KycSignalDto[];
  @ApiProperty({ type: [KycFieldValueDto] }) comparisons: KycFieldValueDto[];
}
