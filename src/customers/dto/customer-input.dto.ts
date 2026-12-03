import { getCountries } from 'libphonenumber-js/max';
import {
  normalizeCustomerPhone,
  isValidCustomerPhone,
} from '../customer-rules.js';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsEmail,
  IsIn,
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateBy,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import {
  CUSTOMER_TYPES,
  REVIEW_KINDS,
  REVIEW_STATES,
  WALLET_NETWORKS,
  type CustomerType,
} from '../customer.types.js';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;
export class CustomerVersionDto {
  @ApiProperty({ minimum: 1, type: 'integer' })
  @IsInt()
  @Min(1)
  version: number;
}
export class CustomerPersonInputDto {
  @ApiProperty({ type: String, maxLength: 100 })
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  firstName: string;
  @ApiProperty({ type: String, maxLength: 100 })
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  middleName: string;
  @ApiProperty({ type: String, maxLength: 100 })
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  lastName: string;
}
export class RepresentativeInputDto extends CustomerPersonInputDto {
  @ApiProperty({ type: String, maxLength: 500 })
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(500)
  position: string;
  @ApiProperty({ type: String, maxLength: 1000 })
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(1000)
  authority: string;
}
export class UpdateRepresentativeDto extends RepresentativeInputDto {
  @ApiProperty({ type: Number, minimum: 1 }) @IsInt() @Min(1) version: number;
}
export class CreateCustomerDto {
  @ApiProperty({ type: String, enum: CUSTOMER_TYPES })
  @IsIn(CUSTOMER_TYPES)
  customerType: CustomerType;
  @ApiProperty({ type: String, format: 'email', maxLength: 254 })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  @IsEmail()
  @MaxLength(254)
  email: string;
  @ApiPropertyOptional({
    type: String,
    minLength: 2,
    maxLength: 2,
    pattern: '^[A-Z]{2}$',
    example: 'KZ',
    description:
      'Страна телефонного номера (ISO alpha-2), независимая от гражданства. Контекст ввода и проверки; отдельно в БД не сохраняется.',
  })
  @IsOptional()
  @IsIn(getCountries())
  phoneCountry?: string;
  @ApiProperty({
    type: String,
    maxLength: 32,
    description:
      'Телефон по правилам национального плана нумерации. Международный номер или национальный номер с phoneCountry; сохраняется в E.164.',
  })
  @Transform(
    ({ value, obj }: { value: unknown; obj: Record<string, unknown> }) =>
      normalizeCustomerPhone(value, obj.phoneCountry),
  )
  @IsString()
  @ValidateBy({
    name: 'isPhoneNumber',
    validator: {
      validate: (value: unknown, args) =>
        isValidCustomerPhone(
          value,
          (args?.object as { phoneCountry?: string } | undefined)?.phoneCountry,
        ),
    },
  })
  @MaxLength(32)
  phone: string;
  @ApiProperty({ type: String, maxLength: 64 })
  @Transform(trim)
  @IsString()
  @Matches(/^@?[a-zA-Z0-9_]{3,63}$/u)
  @MaxLength(64)
  telegram: string;
  @ApiProperty({ type: String, maxLength: 12 })
  @Transform(trim)
  @IsString()
  @Matches(/^(?:[0-9]{10}|[0-9]{12})$/u)
  inn: string;
  @ApiPropertyOptional({ type: String, maxLength: 100 })
  @ValidateIf((o: CreateCustomerDto) => o.customerType !== 'company')
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  firstName?: string;
  @ApiPropertyOptional({ type: String, maxLength: 100 })
  @ValidateIf((o: CreateCustomerDto) => o.customerType !== 'company')
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  middleName?: string;
  @ApiPropertyOptional({ type: String, maxLength: 100 })
  @ValidateIf((o: CreateCustomerDto) => o.customerType !== 'company')
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  lastName?: string;
  @ApiPropertyOptional({ type: String, maxLength: 500 })
  @ValidateIf((o: CreateCustomerDto) => o.customerType === 'company')
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(500)
  companyName?: string;
  @ApiPropertyOptional({ type: String, maxLength: 500 })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500)
  shortName?: string;
  @ApiPropertyOptional({ type: String, maxLength: 9 })
  @ValidateIf((o: CreateCustomerDto) => o.customerType === 'company')
  @IsString()
  @Matches(/^[0-9]{9}$/u)
  kpp?: string;
  @ApiPropertyOptional({ type: String, maxLength: 13 })
  @ValidateIf((o: CreateCustomerDto) => o.customerType === 'company')
  @IsString()
  @Matches(/^[0-9]{13}$/u)
  ogrn?: string;
  @ApiPropertyOptional({ type: String, maxLength: 1000 })
  @ValidateIf((o: CreateCustomerDto) => o.customerType === 'company')
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(1000)
  legalAddress?: string;
  @ApiPropertyOptional({ type: String, maxLength: 1000 })
  @ValidateIf((o: CreateCustomerDto) => o.customerType === 'company')
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(1000)
  registrationPlace?: string;
  @ApiPropertyOptional({ type: String, maxLength: 15 })
  @ValidateIf((o: CreateCustomerDto) => o.customerType === 'entrepreneur')
  @IsString()
  @Matches(/^[0-9]{15}$/u)
  ogrnip?: string;
  @ApiPropertyOptional({
    type: String,
    maxLength: 1000,
    description:
      'Адрес регистрации физического лица, являющегося индивидуальным предпринимателем.',
  })
  @ValidateIf((o: CreateCustomerDto) => o.customerType === 'entrepreneur')
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(1000)
  registeredAddress?: string;
  @ApiPropertyOptional({ type: Boolean, default: false })
  @IsOptional()
  @IsBoolean()
  usesNpd?: boolean;
  @ApiPropertyOptional({ type: RepresentativeInputDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => RepresentativeInputDto)
  representative?: RepresentativeInputDto;
}
export class UpdateCustomerDto extends PartialType(CreateCustomerDto) {
  @ApiProperty({ type: Number, minimum: 1 }) @IsInt() @Min(1) version: number;
}
export class ListCustomersDto {
  @ApiPropertyOptional({ type: String, maxLength: 200 })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  search?: string;
  @ApiPropertyOptional({ type: String, enum: CUSTOMER_TYPES })
  @IsOptional()
  @IsIn(CUSTOMER_TYPES)
  type?: CustomerType;
  @ApiPropertyOptional({
    type: String,
    enum: ['createdAt', 'name'],
    default: 'createdAt',
  })
  @IsIn(['createdAt', 'name'])
  sort: 'createdAt' | 'name' = 'createdAt';
  @ApiPropertyOptional({ type: String, enum: ['asc', 'desc'], default: 'desc' })
  @IsIn(['asc', 'desc'])
  direction: 'asc' | 'desc' = 'desc';
  @ApiPropertyOptional({ type: Number, minimum: 1, default: 1 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100000)
  page = 1;
  @ApiPropertyOptional({ type: Number, minimum: 1, maximum: 100, default: 25 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit = 25;
}
export class CustomerQuestionnaireDto extends CustomerVersionDto {
  @ApiProperty({ type: String, maxLength: 4000 })
  @Transform(trim)
  @IsString()
  @MaxLength(4000)
  activityDescription: string;
  @ApiProperty({ type: String, maxLength: 4000 })
  @Transform(trim)
  @IsString()
  @MaxLength(4000)
  purchasePurpose: string;
  @ApiProperty({ type: String, maxLength: 4000 })
  @Transform(trim)
  @IsString()
  @MaxLength(4000)
  salePurpose: string;
}
export class BankAccountInputDto {
  @ApiProperty({ type: String, maxLength: 500 })
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(500)
  bank: string;
  @ApiProperty({ type: String, pattern: '^[0-9]{9}$' })
  @Matches(/^[0-9]{9}$/u)
  bik: string;
  @ApiProperty({ type: String, pattern: '^[0-9]{20}$' })
  @Matches(/^[0-9]{20}$/u)
  accountNumber: string;
  @ApiProperty({ type: String, pattern: '^[0-9]{20}$' })
  @Matches(/^[0-9]{20}$/u)
  correspondentAccount: string;
}
export class UpdateBankAccountDto extends BankAccountInputDto {
  @ApiProperty({ type: Number, minimum: 1 }) @IsInt() @Min(1) version: number;
}
export class CustomerNoteInputDto {
  @ApiProperty({ type: String, maxLength: 4000 })
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(4000)
  text: string;
}
export class CustomerIdentityInputDto extends CustomerVersionDto {
  @ApiPropertyOptional({
    type: String,
    maxLength: 80,
    description:
      'Версия правил конкретного образца документа. Для другого или ранее выданного образца поле не передаётся; ручная проверка сохраняется.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  formatCode?: string;

  @ApiProperty({ type: Number, minimum: 1 })
  @IsInt()
  @Min(1)
  documentTypeId: number;
  @ApiProperty({ type: String, format: 'date' })
  @IsISO8601({ strict: true })
  @Matches(/^\d{4}-\d{2}-\d{2}$/u)
  birthDate: string;
  @ApiProperty({ type: String, maxLength: 100 })
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  citizenship: string;
  @ApiProperty({ type: String, maxLength: 1000 })
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(1000)
  address: string;
  @ApiProperty({ type: String, maxLength: 100 })
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  number: string;
  @ApiPropertyOptional({ type: String, maxLength: 100 })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(100)
  series?: string;
  @ApiProperty({ type: String, format: 'date' })
  @IsISO8601({ strict: true })
  @Matches(/^\d{4}-\d{2}-\d{2}$/u)
  issuedAt: string;
  @ApiProperty({ type: String, maxLength: 500 })
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(500)
  issuedBy: string;
  @ApiProperty({ type: String, maxLength: 100 })
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  issuingCountry: string;
  @ApiPropertyOptional({ type: String, maxLength: 100 })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(100)
  departmentCode?: string;
  @ApiPropertyOptional({ type: String, format: 'date' })
  @IsOptional()
  @IsISO8601({ strict: true })
  @Matches(/^\d{4}-\d{2}-\d{2}$/u)
  expiresAt?: string;
  @ApiPropertyOptional({ type: String, maxLength: 1000 })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(1000)
  rightToStayDocument?: string;
  @ApiPropertyOptional({ type: String, format: 'date' })
  @IsOptional()
  @IsISO8601({ strict: true })
  @Matches(/^\d{4}-\d{2}-\d{2}$/u)
  rightToStayExpiresAt?: string;
}
export class CustomerReviewInputDto extends CustomerVersionDto {
  @ApiPropertyOptional({ type: 'integer', minimum: 1, maximum: 2147483647 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(2147483647)
  sourceCompanyCheckId?: number;

  @ApiProperty({ type: String, enum: REVIEW_KINDS })
  @IsIn(REVIEW_KINDS)
  kind: (typeof REVIEW_KINDS)[number];
  @ApiProperty({ type: String, enum: REVIEW_STATES })
  @IsIn(REVIEW_STATES)
  state: (typeof REVIEW_STATES)[number];
  @ApiPropertyOptional({ type: Number, minimum: 1 })
  @IsOptional()
  @IsInt()
  @Min(1)
  personId?: number;
  @ApiProperty({ type: String, maxLength: 2000 })
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(2000)
  evidence: string;
  @ApiPropertyOptional({ type: String, format: 'date' })
  @IsOptional()
  @IsISO8601({ strict: true })
  @Matches(/^\d{4}-\d{2}-\d{2}$/u)
  expiresOn?: string;
  @ApiPropertyOptional({ type: Boolean, default: false })
  @IsOptional()
  @IsBoolean()
  rightToStayRequired?: boolean;
}
export class CustomerWalletInputDto {
  @ApiProperty({ type: String, enum: WALLET_NETWORKS })
  @IsIn(WALLET_NETWORKS)
  network: (typeof WALLET_NETWORKS)[number];
  @ApiProperty({ type: String, maxLength: 100 })
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  address: string;
  @ApiProperty({ type: String, maxLength: 200 })
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  label: string;
}

export class CustomerPersonContextDto {
  @ApiPropertyOptional({ type: Number, minimum: 1 })
  @Type(() => Number)
  @IsOptional()
  @IsInt()
  @Min(1)
  representativeId?: number;
}
export class CustomerActivityQueryDto {
  @ApiPropertyOptional({ type: String, maxLength: 1024 })
  @IsOptional()
  @IsString()
  @MaxLength(1024)
  cursor?: string;
  @ApiPropertyOptional({ type: Number, minimum: 1, maximum: 100, default: 25 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit = 25;
}
