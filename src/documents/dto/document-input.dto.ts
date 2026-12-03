import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsInt, IsOptional, IsUUID, Min } from 'class-validator';
import { Type } from 'class-transformer';
import {
  DOCUMENT_KINDS,
  type DocumentKind,
} from '../../customers/customer.types.js';

export class UploadCustomerDocumentDto {
  @ApiProperty({ type: String, enum: DOCUMENT_KINDS })
  @IsIn(DOCUMENT_KINDS)
  kind: DocumentKind;
  @ApiPropertyOptional({ type: Number, minimum: 1 })
  @Type(() => Number)
  @IsOptional()
  @IsInt()
  @Min(1)
  representativeId?: number;
}
export class GenerateCustomerConsentDto {
  @ApiPropertyOptional({ type: Number, minimum: 1 })
  @IsOptional()
  @IsInt()
  @Min(1)
  representativeId?: number;
}
export class AttachSignedConsentDto {
  @ApiProperty({ type: String, format: 'uuid' }) @IsUUID() fileId: string;
}
export interface UploadedCustomerFile {
  buffer: Buffer;
  originalname: string;
  size: number;
}
