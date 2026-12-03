import { Expose, Type } from 'class-transformer';
import { ApiProperty } from '@nestjs/swagger';

export class CustomerBankAccountResponseDto {
  @Expose()
  @ApiProperty({ type: Number, nullable: false, minimum: 0 })
  customerBankAccountId: number;
  @Expose()
  @ApiProperty({ type: Number, nullable: false, minimum: 0 })
  customerId: number;
  @Expose() @ApiProperty({ type: String, nullable: false }) bank: string;
  @Expose() @ApiProperty({ type: String, nullable: false }) bik: string;
  @Expose()
  @ApiProperty({ type: String, nullable: false })
  accountNumber: string;
  @Expose()
  @ApiProperty({ type: String, nullable: false })
  correspondentAccount: string;
  @Expose()
  @ApiProperty({ type: Number, nullable: false, minimum: 0 })
  version: number;
  @Expose()
  @ApiProperty({ type: Number, nullable: false, minimum: 0 })
  createdBy: number;
  @Expose()
  @ApiProperty({ type: String, format: 'date-time', nullable: false })
  createdAt: Date;
  @Expose()
  @ApiProperty({ type: String, format: 'date-time', nullable: false })
  updatedAt: Date;
}

export class CustomerConsentResponseDto {
  @Expose()
  @ApiProperty({ type: String, nullable: false })
  customerConsentId: string;
  @Expose()
  @ApiProperty({ type: Number, nullable: false, minimum: 0 })
  customerId: number;
  @Expose()
  @ApiProperty({ type: Number, nullable: false, minimum: 0 })
  customerPersonId: number;
  @Expose()
  @ApiProperty({ type: Number, nullable: false, minimum: 0 })
  customerIdentityDocumentId: number;
  @Expose()
  @ApiProperty({ type: String, nullable: false })
  templateVersion: string;
  @Expose()
  @ApiProperty({ type: String, nullable: false })
  templateHash: string;
  @Expose()
  @ApiProperty({ type: Boolean, nullable: false })
  placeholder: boolean;
  @Expose()
  @ApiProperty({
    type: String,
    enum: ['generated', 'signed_uploaded', 'revoked', 'superseded'],
    nullable: false,
  })
  state: 'generated' | 'signed_uploaded' | 'revoked' | 'superseded';
  @Expose() @ApiProperty({ type: String, nullable: true }) signedFileId:
    string | null;
  @Expose()
  @ApiProperty({ type: Number, nullable: false, minimum: 0 })
  createdBy: number;
  @Expose()
  @ApiProperty({ type: String, format: 'date-time', nullable: false })
  createdAt: Date;
  @Expose()
  @ApiProperty({ type: String, format: 'date-time', nullable: false })
  updatedAt: Date;
}

export class CustomerIdentityDocumentResponseDto {
  @Expose()
  @ApiProperty({ type: Number, nullable: false, minimum: 0 })
  customerIdentityDocumentId: number;
  @Expose()
  @ApiProperty({ type: Number, nullable: false, minimum: 0 })
  customerId: number;
  @Expose()
  @ApiProperty({ type: Number, nullable: false, minimum: 0 })
  customerPersonId: number;
  @Expose()
  @ApiProperty({ type: Number, nullable: false, minimum: 0 })
  revision: number;
  @Expose() @ApiProperty({ type: Boolean, nullable: false }) isCurrent: boolean;
  @Expose()
  @ApiProperty({ type: Number, nullable: false, minimum: 0 })
  documentTypeId: number;
  @Expose() @ApiProperty({ type: String, nullable: false }) numberMask: string;
  @Expose()
  @ApiProperty({ type: Number, nullable: false, minimum: 0 })
  createdBy: number;
  @Expose()
  @ApiProperty({ type: String, format: 'date-time', nullable: false })
  createdAt: Date;
  @Expose()
  @ApiProperty({ type: String, format: 'date-time', nullable: false })
  updatedAt: Date;
}

export class CustomerNoteResponseDto {
  @Expose() @ApiProperty({ type: String, nullable: true }) authorDisplayName:
    string | null;
  @Expose()
  @ApiProperty({ type: Number, nullable: false, minimum: 0 })
  customerNoteId: number;
  @Expose()
  @ApiProperty({ type: Number, nullable: false, minimum: 0 })
  customerId: number;
  @Expose() @ApiProperty({ type: String, nullable: false }) text: string;
  @Expose()
  @ApiProperty({ type: Number, nullable: false, minimum: 0 })
  createdBy: number;
  @Expose()
  @ApiProperty({ type: String, format: 'date-time', nullable: false })
  createdAt: Date;
  @Expose()
  @ApiProperty({ type: String, format: 'date-time', nullable: false })
  updatedAt: Date;
}

export class CustomerPersonResponseDto {
  @Expose()
  @ApiProperty({ type: Number, nullable: false, minimum: 0 })
  customerPersonId: number;
  @Expose()
  @ApiProperty({ type: Number, nullable: false, minimum: 0 })
  customerId: number;
  @Expose()
  @ApiProperty({
    type: String,
    enum: ['individual', 'representative'],
    nullable: false,
  })
  personRole: 'individual' | 'representative';
  @Expose() @ApiProperty({ type: String, nullable: false }) firstName: string;
  @Expose() @ApiProperty({ type: String, nullable: false }) middleName: string;
  @Expose() @ApiProperty({ type: String, nullable: false }) lastName: string;
  @Expose() @ApiProperty({ type: String, nullable: true }) position:
    string | null;
  @Expose() @ApiProperty({ type: String, nullable: true }) authority:
    string | null;
  @Expose()
  @ApiProperty({ type: Number, nullable: false, minimum: 0 })
  version: number;
  @Expose()
  @ApiProperty({ type: Number, nullable: false, minimum: 0 })
  createdBy: number;
  @Expose()
  @ApiProperty({ type: String, format: 'date-time', nullable: false })
  createdAt: Date;
  @Expose()
  @ApiProperty({ type: String, format: 'date-time', nullable: false })
  updatedAt: Date;
}

export class CustomerQuestionnaireResponseDto {
  @Expose()
  @ApiProperty({ type: Number, nullable: false, minimum: 0 })
  customerQuestionnaireId: number;
  @Expose()
  @ApiProperty({ type: Number, nullable: false, minimum: 0 })
  customerId: number;
  @Expose()
  @ApiProperty({ type: String, nullable: false })
  activityDescription: string;
  @Expose()
  @ApiProperty({ type: String, nullable: false })
  purchasePurpose: string;
  @Expose() @ApiProperty({ type: String, nullable: false }) salePurpose: string;
  @Expose()
  @ApiProperty({ type: Number, nullable: false, minimum: 0 })
  version: number;
  @Expose()
  @ApiProperty({ type: Number, nullable: false, minimum: 0 })
  createdBy: number;
  @Expose()
  @ApiProperty({ type: String, format: 'date-time', nullable: false })
  createdAt: Date;
  @Expose()
  @ApiProperty({ type: String, format: 'date-time', nullable: false })
  updatedAt: Date;
}

export class CustomerReviewResponseDto {
  @Expose()
  @ApiProperty({ type: 'integer', nullable: true, minimum: 1 })
  sourceCompanyCheckId: number | null;

  @Expose()
  @ApiProperty({ type: Number, nullable: false, minimum: 0 })
  customerReviewId: number;
  @Expose()
  @ApiProperty({ type: Number, nullable: false, minimum: 0 })
  customerId: number;
  @Expose()
  @ApiProperty({ type: Number, nullable: true, minimum: 0 })
  customerPersonId: number | null;
  @Expose()
  @ApiProperty({ type: Number, nullable: true, minimum: 0 })
  customerIdentityDocumentId: number | null;
  @Expose()
  @ApiProperty({ type: Number, nullable: false, minimum: 0 })
  customerVersion: number;
  @Expose()
  @ApiProperty({ type: Number, nullable: true, minimum: 0 })
  personVersion: number | null;
  @Expose()
  @ApiProperty({
    type: String,
    enum: ['kyc', 'identity_document', 'representative_authority', 'npd'],
    nullable: false,
  })
  kind: 'kyc' | 'identity_document' | 'representative_authority' | 'npd';
  @Expose()
  @ApiProperty({
    type: String,
    enum: ['not_started', 'in_review', 'passed', 'attention'],
    nullable: false,
  })
  state: 'not_started' | 'in_review' | 'passed' | 'attention';
  @Expose() @ApiProperty({ type: String, nullable: false }) evidence: string;
  @Expose() @ApiProperty({ type: String, nullable: true }) expiresOn:
    string | null;
  @Expose()
  @ApiProperty({ type: Boolean, nullable: false })
  rightToStayRequired: boolean;
  @Expose()
  @ApiProperty({ type: Number, nullable: false, minimum: 0 })
  createdBy: number;
  @Expose()
  @ApiProperty({ type: String, format: 'date-time', nullable: false })
  createdAt: Date;
  @Expose()
  @ApiProperty({ type: String, format: 'date-time', nullable: false })
  updatedAt: Date;
}

export class CustomerWalletResponseDto {
  @Expose()
  @ApiProperty({ type: Number, nullable: false, minimum: 0 })
  customerWalletId: number;
  @Expose()
  @ApiProperty({ type: Number, nullable: false, minimum: 0 })
  customerId: number;
  @Expose()
  @ApiProperty({ type: String, enum: ['TRC20', 'ERC20'], nullable: false })
  network: 'TRC20' | 'ERC20';
  @Expose() @ApiProperty({ type: String, nullable: false }) address: string;
  @Expose()
  @ApiProperty({ type: String, nullable: false })
  canonicalAddress: string;
  @Expose() @ApiProperty({ type: String, nullable: false }) label: string;
  @Expose()
  @ApiProperty({
    type: String,
    enum: ['pending', 'verified', 'rejected', 'revoked'],
    nullable: false,
  })
  ownershipStatus: 'pending' | 'verified' | 'rejected' | 'revoked';
  @Expose() @ApiProperty({ type: String, nullable: true }) verificationMethod:
    string | null;
  @Expose()
  @ApiProperty({ type: String, nullable: true })
  verificationEvidence: string | null;
  @Expose()
  @ApiProperty({ type: Number, nullable: true, minimum: 0 })
  verifiedBy: number | null;
  @Expose()
  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  verifiedAt: Date | null;
  @Expose()
  @ApiProperty({ type: Number, nullable: false, minimum: 0 })
  version: number;
  @Expose()
  @ApiProperty({ type: Number, nullable: false, minimum: 0 })
  createdBy: number;
  @Expose()
  @ApiProperty({ type: String, format: 'date-time', nullable: false })
  createdAt: Date;
  @Expose()
  @ApiProperty({ type: String, format: 'date-time', nullable: false })
  updatedAt: Date;
}

export class CustomerResponseDto {
  @Expose()
  @ApiProperty({ type: Number, nullable: false, minimum: 0 })
  customerId: number;
  @Expose()
  @ApiProperty({
    type: String,
    enum: ['individual', 'self_employed', 'entrepreneur', 'company'],
    nullable: false,
  })
  customerType: 'individual' | 'self_employed' | 'entrepreneur' | 'company';
  @Expose() @ApiProperty({ type: String, nullable: false }) email: string;
  @Expose() @ApiProperty({ type: String, nullable: false }) phone: string;
  @Expose() @ApiProperty({ type: String, nullable: false }) telegram: string;
  @Expose() @ApiProperty({ type: String, nullable: false }) inn: string;
  @Expose() @ApiProperty({ type: String, nullable: true }) companyName:
    string | null;
  @Expose() @ApiProperty({ type: String, nullable: true }) shortName:
    string | null;
  @Expose() @ApiProperty({ type: String, nullable: true }) kpp: string | null;
  @Expose() @ApiProperty({ type: String, nullable: true }) ogrn: string | null;
  @Expose() @ApiProperty({ type: String, nullable: true }) ogrnip:
    string | null;
  @Expose() @ApiProperty({ type: String, nullable: true }) legalAddress:
    string | null;
  @Expose() @ApiProperty({ type: String, nullable: true }) registrationPlace:
    string | null;
  @Expose() @ApiProperty({ type: String, nullable: true }) registeredAddress:
    string | null;
  @Expose() @ApiProperty({ type: Boolean, nullable: false }) usesNpd: boolean;
  @Expose()
  @ApiProperty({ type: Number, nullable: false, minimum: 0 })
  version: number;
  @Expose()
  @ApiProperty({ type: Number, nullable: false, minimum: 0 })
  createdBy: number;
  @Expose()
  @ApiProperty({ type: String, format: 'date-time', nullable: false })
  createdAt: Date;
  @Expose()
  @ApiProperty({ type: String, format: 'date-time', nullable: false })
  updatedAt: Date;
}

export class IdentityDocumentTypeResponseDto {
  @Expose()
  @ApiProperty({ type: Number, nullable: false, minimum: 0 })
  identityDocumentTypeId: number;
  @Expose() @ApiProperty({ type: String, nullable: false }) code: string;
  @Expose() @ApiProperty({ type: String, nullable: false }) name: string;
  @Expose() @ApiProperty({ type: Boolean, nullable: false }) enabled: boolean;
  @Expose()
  @ApiProperty({ type: Number, nullable: false, minimum: 0 })
  rulesVersion: number;
  @Expose()
  @ApiProperty({ type: String, format: 'date-time', nullable: false })
  createdAt: Date;
  @Expose()
  @ApiProperty({ type: String, format: 'date-time', nullable: false })
  updatedAt: Date;
}

export class DocumentFileResponseDto {
  @Expose()
  @ApiProperty({ type: String, nullable: false })
  documentFileId: string;
  @Expose()
  @ApiProperty({ type: Number, nullable: false, minimum: 0 })
  customerId: number;
  @Expose()
  @ApiProperty({ type: Number, nullable: true, minimum: 0 })
  customerPersonId: number | null;
  @Expose()
  @ApiProperty({
    type: String,
    enum: ['consent', 'identity', 'charter', 'authority', 'other'],
    nullable: false,
  })
  kind: 'consent' | 'identity' | 'charter' | 'authority' | 'other';
  @Expose()
  @ApiProperty({ type: String, nullable: false })
  originalName: string;
  @Expose() @ApiProperty({ type: String, nullable: false }) mimeType: string;
  @Expose()
  @ApiProperty({ type: Number, nullable: false, minimum: 0 })
  sizeBytes: number;
  @Expose() @ApiProperty({ type: String, nullable: false }) sha256: string;
  @Expose()
  @ApiProperty({
    type: String,
    enum: ['pending_storage', 'available', 'rejected'],
    nullable: false,
  })
  state: 'pending_storage' | 'available' | 'rejected';
  @Expose() @ApiProperty({ type: String, nullable: true }) storageError:
    string | null;
  @Expose()
  @ApiProperty({ type: Number, nullable: false, minimum: 0 })
  createdBy: number;
  @Expose()
  @ApiProperty({ type: String, format: 'date-time', nullable: false })
  createdAt: Date;
  @Expose()
  @ApiProperty({ type: String, format: 'date-time', nullable: false })
  updatedAt: Date;
}

export class CustomerReadinessCheckDto {
  @Expose() @ApiProperty({ type: String }) code: string;
  @Expose() @ApiProperty({ type: String }) label: string;
  @Expose() @ApiProperty({ type: Boolean }) passed: boolean;
}
export class CustomerReadinessDto {
  @Expose() @ApiProperty({ type: Boolean }) ready: boolean;
  @Expose()
  @ApiProperty({ type: [CustomerReadinessCheckDto] })
  checks: CustomerReadinessCheckDto[];
  @Expose() @ApiProperty({ type: [String] }) missingSteps: string[];
  @Expose()
  @ApiProperty({ type: String, format: 'date-time' })
  evaluatedAt: string;
  @Expose() @ApiProperty({ type: Number }) version: number;
}
export class CustomerStatisticsDto {
  @Expose() @ApiProperty({ type: Boolean, example: false }) available: boolean;
  @Expose() @ApiProperty({ type: String, nullable: true }) turnoverRub:
    string | null;
  @Expose() @ApiProperty({ type: Number, nullable: true }) operationCount:
    number | null;
}
export class CustomerWalletVerificationResponseDto {
  @Expose() @ApiProperty({ type: Number }) customerWalletVerificationId: number;
  @Expose() @ApiProperty({ type: Number }) customerId: number;
  @Expose() @ApiProperty({ type: Number }) customerWalletId: number;
  @Expose() @ApiProperty({ type: Number }) walletVersion: number;
  @Expose()
  @ApiProperty({ type: String, enum: ['verified', 'revoked'] })
  state: 'verified' | 'revoked';
  @Expose() @ApiProperty({ type: String }) evidence: string;
  @Expose() @ApiProperty({ type: Number }) createdBy: number;
  @Expose() @ApiProperty({ type: String, format: 'date-time' }) createdAt: Date;
}

export class CustomerDetailResponseDto extends CustomerResponseDto {
  @Expose()
  @ApiProperty({ type: [CustomerWalletVerificationResponseDto] })
  walletVerifications: CustomerWalletVerificationResponseDto[];
  @Expose() @ApiProperty({ type: String }) displayName: string;
  @Expose()
  @ApiProperty({ type: [CustomerPersonResponseDto] })
  persons: CustomerPersonResponseDto[];
  @Expose()
  @ApiProperty({ type: [CustomerIdentityDocumentResponseDto] })
  identityDocuments: CustomerIdentityDocumentResponseDto[];
  @Expose()
  @ApiProperty({ type: [CustomerReviewResponseDto] })
  reviews: CustomerReviewResponseDto[];
  @Expose()
  @ApiProperty({ type: [CustomerBankAccountResponseDto] })
  bankAccounts: CustomerBankAccountResponseDto[];
  @Expose()
  @ApiProperty({ type: CustomerQuestionnaireResponseDto, nullable: true })
  questionnaire: CustomerQuestionnaireResponseDto | null;
  @Expose()
  @ApiProperty({ type: [CustomerWalletResponseDto] })
  wallets: CustomerWalletResponseDto[];
  @Expose()
  @ApiProperty({ type: [DocumentFileResponseDto] })
  documents: DocumentFileResponseDto[];
  @Expose()
  @ApiProperty({ type: [CustomerConsentResponseDto] })
  consents: CustomerConsentResponseDto[];
  @Expose()
  @ApiProperty({ type: CustomerStatisticsDto })
  statistics: CustomerStatisticsDto;
}
export class CustomerDirectoryItemDto extends CustomerResponseDto {
  @Expose() @ApiProperty({ type: Boolean }) ready: boolean;
  @Expose() @ApiProperty({ type: Boolean }) hasSignedConsent: boolean;
  @Expose()
  @ApiProperty({
    type: String,
    enum: ['not_started', 'in_review', 'passed', 'attention'],
  })
  kycState: 'not_started' | 'in_review' | 'passed' | 'attention';
  @Expose() @ApiProperty({ type: String }) displayName: string;
  @Expose()
  @ApiProperty({ type: CustomerStatisticsDto })
  statistics: CustomerStatisticsDto;
}
export class CustomerPageResponseDto {
  @Expose()
  @ApiProperty({ type: [CustomerDirectoryItemDto] })
  items: CustomerDirectoryItemDto[];
  @Expose() @ApiProperty({ type: Number }) total: number;
  @Expose() @ApiProperty({ type: Number }) page: number;
  @Expose() @ApiProperty({ type: Number }) limit: number;
}
export class CustomerNotePageResponseDto {
  @Expose()
  @ApiProperty({ type: [CustomerNoteResponseDto] })
  items: CustomerNoteResponseDto[];
  @Expose() @ApiProperty({ type: String, nullable: true }) nextCursor:
    string | null;
}
export class CustomerActivityItemDto {
  @Expose() @ApiProperty({ type: String }) id: string;
  @Expose()
  @ApiProperty({ type: String, format: 'date-time' })
  occurredAt: Date;
  @Expose() @ApiProperty({ type: String }) action: string;
  @Expose() @ApiProperty({ type: Number, nullable: true }) actorUserId:
    number | null;
  @Expose() @ApiProperty({ type: Number, nullable: true }) effectiveUserId:
    number | null;
  @Expose() @ApiProperty({ type: String, nullable: true }) actorDisplayName:
    string | null;
  @Expose()
  @ApiProperty({ type: String, nullable: true })
  impersonationSessionUuid: string | null;
  @Expose() @ApiProperty({ type: Object }) details: Record<string, unknown>;
}
export class CustomerActivityPageDto {
  @Expose()
  @ApiProperty({ type: [CustomerActivityItemDto] })
  items: CustomerActivityItemDto[];
  @Expose() @ApiProperty({ type: String, nullable: true }) nextCursor:
    string | null;
}
export class CustomerCountryResponseDto {
  @Expose() @ApiProperty({ type: Number }) countryId: number;
  @Expose()
  @ApiProperty({ type: String, minLength: 2, maxLength: 2 })
  code: string;
  @Expose() @ApiProperty({ type: String }) name: string;
  @Expose() @ApiProperty({ type: String, nullable: true }) callingCode:
    string | null;
}
export class CustomerDocumentFormatResponseDto {
  @Expose() @ApiProperty({ type: String }) code: string;
  @Expose() @ApiProperty({ type: String }) countryCode: string;
  @Expose() @ApiProperty({ type: String }) documentTypeCode: string;
  @Expose() @ApiProperty({ type: String }) name: string;
  @Expose() @ApiProperty({ type: String }) seriesPattern: string;
  @Expose() @ApiProperty({ type: String }) numberPattern: string;
  @Expose() @ApiProperty({ type: String }) seriesHint: string;
  @Expose() @ApiProperty({ type: String }) numberHint: string;
  @Expose() @ApiProperty({ type: Boolean }) departmentCodeRequired: boolean;
  @Expose() @ApiProperty({ type: Boolean }) expiresAtRequired: boolean;
}

export class CustomerConfigurationResponseDto {
  @Expose()
  @Type(() => CustomerDocumentFormatResponseDto)
  @ApiProperty({ type: [CustomerDocumentFormatResponseDto] })
  documentFormats: CustomerDocumentFormatResponseDto[];
  @Expose()
  @Type(() => CustomerCountryResponseDto)
  @ApiProperty({ type: [CustomerCountryResponseDto] })
  countries: CustomerCountryResponseDto[];
  @Expose()
  @ApiProperty({ type: [IdentityDocumentTypeResponseDto] })
  identityDocumentTypes: IdentityDocumentTypeResponseDto[];
  @Expose() @ApiProperty({ type: String }) consentTemplateVersion: string;
  @Expose() @ApiProperty({ type: Boolean }) consentTemplatePlaceholder: boolean;
}

export class CustomerHistoryChangeDto {
  @Expose() @ApiProperty({ type: String }) field: string;
  @Expose()
  @ApiProperty({
    type: Object,
    nullable: true,
    oneOf: [{ type: 'string' }, { type: 'number' }, { type: 'boolean' }],
  })
  from: string | number | boolean | null;
  @Expose()
  @ApiProperty({
    type: Object,
    nullable: true,
    oneOf: [{ type: 'string' }, { type: 'number' }, { type: 'boolean' }],
  })
  to: string | number | boolean | null;
}
export class CustomerHistoryRevealDto {
  @Expose()
  @Type(() => CustomerHistoryChangeDto)
  @ApiProperty({ type: [CustomerHistoryChangeDto] })
  changes: CustomerHistoryChangeDto[];
}
