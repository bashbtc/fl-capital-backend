export const INVESTOR_TEST_STATES = [
  'draft',
  'completed',
  'cancelled',
] as const;
export const INVESTOR_DOCUMENT_KINDS = [
  'testing_application',
  'questionnaire',
  'testing_decision',
  'risk_notice',
  'qualification_notice',
  'annual_notice',
  'testing_result_notice',
] as const;
export type InvestorDocumentKind = (typeof INVESTOR_DOCUMENT_KINDS)[number];
export const INVESTOR_ATTACHMENT_ROLES = [
  'package',
  'application',
  'questionnaire',
  'decision',
  'notification',
  'evidence',
] as const;
export interface InvestorQuestion {
  id: string;
  block: number;
  text: string;
}
export interface InvestorSnapshot {
  version: 1;
  customerId: number;
  customerVersion: number;
  personVersion: number;
  personId: number;
  identityId: number;
  fullName: string;
  inn: string;
  phone: string;
  email: string;
  identity: {
    birthDate: string;
    citizenship: string;
    address: string;
    series?: string;
    number: string;
    issuedAt: string;
    issuedBy: string;
    issuingCountry: string;
  };
  employeeName: string;
  generatedAt: string;
  questions: InvestorQuestion[];
  wasQualified: boolean;
  qualificationDate: string | null;
}
