import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsISO8601,
  IsOptional,
  IsUUID,
  Min,
  Max,
  MaxLength,
} from 'class-validator';
import { Type } from 'class-transformer';
import {
  INVESTOR_DOCUMENT_KINDS,
  INVESTOR_TEST_STATES,
  INVESTOR_ATTACHMENT_ROLES,
  type InvestorDocumentKind,
} from '../investors.types.js';
export class CreateInvestorTestDto {
  @ApiProperty({ type: String, format: 'uuid' }) @IsUUID() requestId: string;
}
export class InvestorAttemptVersionDto {
  @ApiProperty({ type: Number, minimum: 1 })
  @IsInt()
  @Min(1)
  attemptVersion: number;
}
export class CompleteInvestorTestDto extends InvestorAttemptVersionDto {
  @ApiProperty({ type: Number, minimum: 1 })
  @IsInt()
  @Min(1)
  investorVersion: number;
  @ApiProperty({ type: Boolean }) @IsBoolean() isQualified: boolean;
  @ApiPropertyOptional({ type: String, format: 'date' })
  @IsOptional()
  @IsISO8601({ strict: true })
  qualifiedOn?: string;
  @ApiProperty({ type: String, format: 'uuid' }) @IsUUID() requestId: string;
}
export class ChangeInvestorQualificationDto {
  @ApiProperty({ type: Number, minimum: 1 })
  @IsInt()
  @Min(1)
  investorVersion: number;
  @ApiProperty({ type: Boolean }) @IsBoolean() isQualified: boolean;
  @ApiPropertyOptional({ type: String, format: 'date' })
  @IsOptional()
  @IsISO8601({ strict: true })
  qualifiedOn?: string;
  @ApiProperty({ type: String, format: 'uuid' })
  @IsUUID()
  sourceAttemptId: string;
}
export class GenerateInvestorDocumentDto {
  @ApiProperty({ enum: INVESTOR_DOCUMENT_KINDS })
  @IsIn(INVESTOR_DOCUMENT_KINDS)
  kind: InvestorDocumentKind;
}
export class AttachInvestorScanDto extends InvestorAttemptVersionDto {
  @ApiProperty({ type: String, format: 'uuid' }) @IsUUID() fileId: string;
  @ApiProperty({ enum: INVESTOR_ATTACHMENT_ROLES })
  @IsIn(INVESTOR_ATTACHMENT_ROLES)
  role: (typeof INVESTOR_ATTACHMENT_ROLES)[number];
  @ApiPropertyOptional({ type: String, format: 'uuid' })
  @IsOptional()
  @IsUUID()
  documentId?: string;
}
export class ListInvestorTestsDto {
  @ApiPropertyOptional({ type: String, maxLength: 300 })
  @IsOptional()
  @MaxLength(300)
  cursor?: string;
  @ApiPropertyOptional({ type: Number, minimum: 1, maximum: 50, default: 20 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  limit: number = 20;
}
export class InvestorAuthorDto {
  @ApiProperty({ type: Number }) userId: number;
  @ApiProperty({ type: String }) fullName: string;
}
export class InvestorTurnoverDto {
  @ApiProperty({ type: Number }) year: number;
  @ApiProperty({ type: String, format: 'date' }) periodStart: string;
  @ApiProperty({ type: String, format: 'date' }) periodEndExclusive: string;
  @ApiProperty({ type: String }) timeZone: string;
  @ApiProperty({ type: String, example: '0' }) amount: string;
  @ApiProperty({ type: String, example: 'RUB' }) currency: string;
  @ApiProperty({ type: Boolean, example: false }) calculated: boolean;
}
export class InvestorSummaryDto {
  @ApiProperty({ type: Boolean }) applicable: boolean;
  @ApiProperty({ type: Boolean, nullable: true }) isQualified: boolean | null;
  @ApiProperty({ type: String, format: 'date', nullable: true }) qualifiedOn:
    string | null;
  @ApiProperty({ type: InvestorAuthorDto, nullable: true })
  assignedBy: InvestorAuthorDto | null;
  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  assignedAt: string | null;
  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  sourceAttemptId: string | null;
  @ApiProperty({ type: Number }) investorVersion: number;
  @ApiProperty({ type: InvestorTurnoverDto }) turnover: InvestorTurnoverDto;
}
export class InvestorDocumentDto {
  @ApiProperty({ type: String, format: 'uuid' }) documentId: string;
  @ApiProperty({ enum: INVESTOR_DOCUMENT_KINDS }) kind: InvestorDocumentKind;
  @ApiProperty({ type: String }) documentNumber: string;
  @ApiProperty({ type: String }) templateVersion: string;
  @ApiProperty({ type: String, format: 'date-time' }) createdAt: string;
}
export class InvestorAttachmentDto {
  @ApiProperty({ type: String, format: 'uuid' }) attachmentId: string;
  @ApiProperty({ type: String, format: 'uuid' }) fileId: string;
  @ApiProperty({ type: String, nullable: true }) fileName: string | null;
  @ApiProperty({ enum: INVESTOR_ATTACHMENT_ROLES })
  role: (typeof INVESTOR_ATTACHMENT_ROLES)[number];
  @ApiProperty({ type: String, format: 'uuid', nullable: true }) documentId:
    string | null;
  @ApiProperty({ type: String, format: 'date-time' }) createdAt: string;
}
export class InvestorTestDto {
  @ApiProperty({ type: String, format: 'uuid' }) attemptId: string;
  @ApiProperty({ type: Number }) attemptNumber: number;
  @ApiProperty({ enum: INVESTOR_TEST_STATES })
  state: (typeof INVESTOR_TEST_STATES)[number];
  @ApiProperty({ type: Number }) version: number;
  @ApiProperty({ type: String, format: 'date-time' }) createdAt: string;
  @ApiProperty({ type: InvestorAuthorDto }) createdBy: InvestorAuthorDto;
  @ApiProperty({ type: Boolean, nullable: true }) decisionIsQualified:
    boolean | null;
  @ApiProperty({ type: String, format: 'date', nullable: true }) qualifiedOn:
    string | null;
  @ApiProperty({ type: InvestorAuthorDto, nullable: true })
  decidedBy: InvestorAuthorDto | null;
  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  decidedAt: string | null;
}
export class InvestorTestDetailDto extends InvestorTestDto {
  @ApiProperty({ type: [InvestorDocumentDto] })
  documents: InvestorDocumentDto[];
  @ApiProperty({ type: [InvestorAttachmentDto] })
  attachments: InvestorAttachmentDto[];
  @ApiProperty({ type: Boolean }) customerDataChanged: boolean;
}
export class InvestorTestPageDto {
  @ApiProperty({ type: [InvestorTestDto] }) items: InvestorTestDto[];
  @ApiProperty({ type: String, nullable: true }) nextCursor: string | null;
}
export class InvestorPreviewDto {
  @ApiProperty({
    type: String,
    description:
      'Защищённый сохранённый HTML для печати, содержит персональные данные.',
  })
  html: string;
}
