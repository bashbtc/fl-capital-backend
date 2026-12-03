import { CustomerCompanyCheckEntity } from '../company-checks/entity/customer-company-check.entity.js';
import { CustomerCompanyCheckRequestEntity } from '../company-checks/entity/customer-company-check-request.entity.js';
import { CompanyCheckProviderStateEntity } from '../company-checks/entity/company-check-provider-state.entity.js';
import { CustomerInvestorAttachmentEntity } from '../investors/entity/customer-investor-attachment.entity.js';
import { CustomerInvestorDocumentEntity } from '../investors/entity/customer-investor-document.entity.js';
import { CustomerInvestorTestEntity } from '../investors/entity/customer-investor-test.entity.js';
import { CustomerOwnershipRevisionEntity } from '../customers/entity/customer-ownership-revision.entity.js';
import { CustomerOwnershipEvidenceEntity } from '../customers/entity/customer-ownership-evidence.entity.js';
import { CountryEntity } from '../customers/entity/country.entity.js';
import { CustomerKycCheckEntity } from '../kyc/entity/customer-kyc-check.entity.js';
import { CustomerKycExchangeEntity } from '../kyc/entity/customer-kyc-exchange.entity.js';
import { CustomerAuditSnapshotEntity } from '../customers/entity/customer-audit-snapshot.entity.js';
import { CustomerWalletVerificationEntity } from '../customers/entity/customer-wallet-verification.entity.js';
import { CustomerBankAccountEntity } from '../customers/entity/customer-bank-account.entity.js';
import { CustomerConsentEntity } from '../customers/entity/customer-consent.entity.js';
import { CustomerIdentityDocumentEntity } from '../customers/entity/customer-identity-document.entity.js';
import { CustomerNoteEntity } from '../customers/entity/customer-note.entity.js';
import { CustomerPersonEntity } from '../customers/entity/customer-person.entity.js';
import { CustomerQuestionnaireEntity } from '../customers/entity/customer-questionnaire.entity.js';
import { CustomerReviewEntity } from '../customers/entity/customer-review.entity.js';
import { CustomerWalletEntity } from '../customers/entity/customer-wallet.entity.js';
import { CustomerEntity } from '../customers/entity/customer.entity.js';
import { IdentityDocumentTypeEntity } from '../customers/entity/identity-document-type.entity.js';
import { DocumentFileEntity } from '../documents/entity/document-file.entity.js';
import { MfaAuthenticatorEntity } from '../auth/entity/mfa-authenticator.entity.js';
import { MfaFailureEntity } from '../auth/entity/mfa-failure.entity.js';
import { RefreshTokenFamilyEntity } from '../auth/entity/refresh-token-family.entity.js';
import { RefreshTokenEntity } from '../auth/entity/refresh-token.entity.js';
import { LoginSessionActivityEntity } from '../sessions/entity/login-session-activity.entity.js';
import { LoginSessionEntity } from '../sessions/entity/login-session.entity.js';
import { RoleEntity } from '../users/entity/role.entity.js';
import { UserEntity } from '../users/entity/user.entity.js';
import { AuditEventEntity } from '../audit/entity/audit-event.entity.js';
import { ImpersonationSessionEntity } from '../impersonation/entity/impersonation-session.entity.js';

export const APPLICATION_ENTITIES = [
  CustomerCompanyCheckEntity,
  CustomerCompanyCheckRequestEntity,
  CompanyCheckProviderStateEntity,
  CustomerInvestorAttachmentEntity,
  CustomerInvestorDocumentEntity,
  CustomerInvestorTestEntity,
  CustomerKycCheckEntity,
  CustomerKycExchangeEntity,
  CountryEntity,
  CustomerAuditSnapshotEntity,
  CustomerWalletVerificationEntity,
  CustomerBankAccountEntity,
  CustomerConsentEntity,
  CustomerIdentityDocumentEntity,
  CustomerNoteEntity,
  CustomerPersonEntity,
  CustomerQuestionnaireEntity,
  CustomerReviewEntity,
  CustomerWalletEntity,
  CustomerEntity,
  CustomerOwnershipRevisionEntity,
  CustomerOwnershipEvidenceEntity,
  IdentityDocumentTypeEntity,
  DocumentFileEntity,
  RoleEntity,
  UserEntity,
  AuditEventEntity,
  ImpersonationSessionEntity,
  RefreshTokenFamilyEntity,
  RefreshTokenEntity,
  LoginSessionEntity,
  LoginSessionActivityEntity,
  MfaAuthenticatorEntity,
  MfaFailureEntity,
] as const;
