import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsDefined,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';

const partyKinds = ['person', 'company'] as const;
const relationshipKinds = ['equity', 'control'] as const;
export const OWNERSHIP_SHARE_FORMAT =
  /^(?:[1-9][0-9]?|0|100)(?:\.[0-9]{1,4})?$/u;
const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class OwnershipPartyDto {
  @ApiProperty({ type: String, format: 'uuid' }) @IsUUID() id: string;
  @ApiProperty({ type: String, enum: partyKinds })
  @IsIn(partyKinds)
  kind: (typeof partyKinds)[number];
  @ApiProperty({ type: String, maxLength: 200 })
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  name: string;
  @ApiPropertyOptional({
    type: String,
    minLength: 2,
    maxLength: 2,
    pattern: '^[A-Z]{2}$',
  })
  @ValidateIf((_object, value: unknown) => value !== undefined)
  @Matches(/^[A-Z]{2}$/u)
  registrationCountry?: string;
  @ApiPropertyOptional({ type: String, maxLength: 64 })
  @Transform(trim)
  @ValidateIf((_object, value: unknown) => value !== undefined)
  @IsString()
  @IsNotEmpty()
  @MaxLength(64)
  registrationNumber?: string;
}

export class OwnershipRelationshipDto {
  @ApiProperty({ type: String, format: 'uuid' }) @IsUUID() id: string;
  @ApiProperty({
    type: String,
    description: 'root или UUID организации в этой структуре.',
  })
  @IsString()
  @MaxLength(36)
  companyId: string;
  @ApiProperty({ type: String, format: 'uuid' }) @IsUUID() ownerId: string;
  @ApiProperty({ type: String, enum: relationshipKinds })
  @IsIn(relationshipKinds)
  kind: (typeof relationshipKinds)[number];
  @ApiProperty({
    type: String,
    nullable: true,
    example: '12.5',
    description:
      'Процент доли в капитале, до четырёх знаков после точки. null для неизвестной доли или иного контроля.',
  })
  @ValidateIf((_object, value: unknown) => value !== null)
  @IsString()
  @Matches(OWNERSHIP_SHARE_FORMAT)
  share: string | null;
  @ApiPropertyOptional({ type: String, maxLength: 500 })
  @Transform(trim)
  @ValidateIf((_object, value: unknown) => value !== undefined)
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  basis?: string;
}

export class OwnershipBeneficiaryDto {
  @ApiProperty({ type: String, format: 'uuid' }) @IsUUID() partyId: string;
  @ApiProperty({ type: String, maxLength: 1000 })
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(1000)
  basis: string;
  @ApiProperty({ type: [String], maxItems: 24 })
  @IsArray()
  @ArrayMaxSize(24)
  @IsUUID(undefined, { each: true })
  relationshipIds: string[];
}

export class OwnershipEvidenceDto {
  @ApiProperty({ type: String, format: 'uuid' }) @IsUUID() fileId: string;
  @ApiProperty({ type: [String], maxItems: 24 })
  @IsArray()
  @ArrayMaxSize(24)
  @IsUUID(undefined, { each: true })
  partyIds: string[];
  @ApiProperty({ type: [String], maxItems: 24 })
  @IsArray()
  @ArrayMaxSize(24)
  @IsUUID(undefined, { each: true })
  relationshipIds: string[];
}

export class OwnershipSnapshotDto {
  @ApiProperty({ type: [OwnershipPartyDto], maxItems: 48 })
  @IsArray()
  @ArrayMaxSize(48)
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  @Type(() => OwnershipPartyDto)
  parties: OwnershipPartyDto[];
  @ApiProperty({ type: [OwnershipRelationshipDto], maxItems: 72 })
  @IsArray()
  @ArrayMaxSize(72)
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  @Type(() => OwnershipRelationshipDto)
  relationships: OwnershipRelationshipDto[];
  @ApiProperty({ type: [OwnershipBeneficiaryDto], maxItems: 24 })
  @IsArray()
  @ArrayMaxSize(24)
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  @Type(() => OwnershipBeneficiaryDto)
  beneficiaries: OwnershipBeneficiaryDto[];
  @ApiProperty({ type: [OwnershipEvidenceDto], maxItems: 24 })
  @IsArray()
  @ArrayMaxSize(24)
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  @Type(() => OwnershipEvidenceDto)
  evidence: OwnershipEvidenceDto[];
  @ApiPropertyOptional({ type: String, maxLength: 2000 })
  @Transform(trim)
  @ValidateIf((_object, value: unknown) => value !== undefined)
  @IsString()
  @IsNotEmpty()
  @MaxLength(2000)
  notes?: string;
}

export class SaveOwnershipDto {
  @ApiProperty({
    type: 'integer',
    nullable: true,
    minimum: 1,
    maximum: 2147483647,
  })
  @ValidateIf((_object, value: unknown) => value !== null)
  @IsInt()
  @Min(1)
  @Max(2_147_483_647)
  expectedRevision: number | null;
  @ApiProperty({ type: OwnershipSnapshotDto })
  @IsDefined()
  @IsObject()
  @ValidateNested()
  @Type(() => OwnershipSnapshotDto)
  snapshot: OwnershipSnapshotDto;
}

export class OwnershipHistoryQueryDto {
  @ApiPropertyOptional({ type: 'integer', minimum: 1, maximum: 2147483647 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(2_147_483_647)
  before?: number;
}

export class OwnershipEvidenceQueryDto {
  @ApiPropertyOptional({ type: String, format: 'uuid' })
  @IsOptional()
  @IsUUID()
  before?: string;
}

export class OwnershipRevisionDto {
  @ApiProperty({ type: 'integer' }) revision: number;
  @ApiProperty({ type: String, format: 'date-time' }) savedAt: string;
  @ApiProperty({ type: String, nullable: true }) savedBy: string | null;
}

export class OwnershipSummaryDto {
  @ApiProperty({ type: Boolean }) applicable: boolean;
  @ApiProperty({ type: OwnershipRevisionDto, nullable: true })
  current: OwnershipRevisionDto | null;
}

export class OwnershipHistoryDto {
  @ApiProperty({ type: [OwnershipRevisionDto] }) items: OwnershipRevisionDto[];
  @ApiProperty({ type: 'integer', nullable: true }) nextBefore: number | null;
}

export class OwnershipFileDto {
  @ApiProperty({ type: String, format: 'uuid' }) fileId: string;
  @ApiProperty({ type: String }) name: string;
  @ApiProperty({
    type: String,
    enum: ['pending_storage', 'available', 'rejected'],
  })
  state: 'pending_storage' | 'available' | 'rejected';
}

export class OwnershipEvidencePageDto {
  @ApiProperty({ type: [OwnershipFileDto] }) items: OwnershipFileDto[];
  @ApiProperty({ type: String, format: 'uuid', nullable: true }) nextBefore:
    string | null;
}

export class OwnershipRevealDto extends OwnershipRevisionDto {
  @ApiProperty({ type: OwnershipSnapshotDto }) snapshot: OwnershipSnapshotDto;
  @ApiProperty({ type: [OwnershipFileDto] }) files: OwnershipFileDto[];
}
