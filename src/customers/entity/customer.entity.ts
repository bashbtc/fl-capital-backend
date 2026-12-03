import { CustomerInvestorTestEntity } from '../../investors/entity/customer-investor-test.entity.js';
import {
  Check,
  ForeignKey,
  Index,
  Column,
  PrimaryGeneratedColumn,
  CreateDateColumn,
  UpdateDateColumn,
  DeleteDateColumn,
  Entity,
} from 'typeorm';
import { CUSTOMER_TYPES } from '../customer.types.js';
import { UserEntity } from '../../users/entity/user.entity.js';
@Check(
  'customer_investor_next_attempt_number_check',
  '(investor_next_attempt_number > 0)',
)
@Check('customer_investor_version_check', '(investor_version > 0)')
@Check(
  'customer_investor_applicability_check',
  "(((customer_type = ANY (ARRAY['individual'::crm.customer_type, 'self_employed'::crm.customer_type, 'entrepreneur'::crm.customer_type])) AND (investor_is_qualified IS NOT NULL)) OR ((customer_type = 'company'::crm.customer_type) AND (investor_is_qualified IS NULL) AND (investor_qualified_on IS NULL) AND (investor_assigned_by IS NULL) AND (investor_assigned_at IS NULL) AND (investor_source_attempt_id IS NULL)))",
)
@Check(
  'customer_investor_date_check',
  '((investor_qualified_on IS NULL) OR (investor_is_qualified IS TRUE))',
)
@Check(
  'customer_investor_assignment_check',
  '(((investor_assigned_by IS NULL) AND (investor_assigned_at IS NULL) AND (investor_source_attempt_id IS NULL)) OR ((investor_assigned_by IS NOT NULL) AND (investor_assigned_at IS NOT NULL) AND (investor_source_attempt_id IS NOT NULL)))',
)
@Check(
  'customer_investor_qualified_check',
  '((investor_is_qualified IS NOT TRUE) OR ((investor_qualified_on IS NOT NULL) AND (investor_assigned_by IS NOT NULL) AND (investor_assigned_at IS NOT NULL) AND (investor_source_attempt_id IS NOT NULL)))',
)
@ForeignKey(
  () => UserEntity,
  ['investorAssignedBy'] as const,
  ['userId'] as const,
  {
    name: 'customer_investor_assigned_by_fkey',
    onDelete: 'RESTRICT',
    onUpdate: 'NO ACTION',
  },
)
@ForeignKey(
  () => CustomerInvestorTestEntity,
  ['customerId', 'investorSourceAttemptId'] as const,
  ['customerId', 'customerInvestorTestId'] as const,
  {
    name: 'customer_investor_source_attempt_fkey',
    onDelete: 'RESTRICT',
    onUpdate: 'NO ACTION',
  },
)
@Entity({
  schema: 'crm',
  name: 'customer',
  comment: 'Persistent customer cards; never authentication accounts.',
})
@Check(
  'customer_check2',
  "((customer_type = 'company'::crm.customer_type) OR ((company_name IS NULL) AND (short_name IS NULL) AND (kpp IS NULL) AND (ogrn IS NULL) AND (legal_address IS NULL) AND (registration_place IS NULL)))",
)
@Check('customer_email_check', "(btrim((email)::text) <> ''::text)")
@Check('customer_phone_check', "(btrim((phone)::text) <> ''::text)")
@Check('customer_telegram_check', "(btrim((telegram)::text) <> ''::text)")
@Check('customer_inn_check', "(btrim((inn)::text) <> ''::text)")
@Check('customer_version_check', '(version > 0)')
@Check('customer_email_check1', '((email)::text = lower(btrim((email)::text)))')
@Check(
  'customer_check',
  "CHECK ((((inn)::text ~ '^[0-9]+$'::text) AND (length((inn)::text) =\nCASE\n    WHEN (customer_type = 'company'::crm.customer_type) THEN 10\n    ELSE 12\nEND)))",
)
@Check(
  'customer_check1',
  "((customer_type = 'company'::crm.customer_type) = ((company_name IS NOT NULL) AND (kpp IS NOT NULL) AND (ogrn IS NOT NULL) AND (legal_address IS NOT NULL) AND (registration_place IS NOT NULL)))",
)
@Check(
  'customer_kpp_check',
  "((kpp IS NULL) OR ((kpp)::text ~ '^[0-9]{9}$'::text))",
)
@Check(
  'customer_ogrn_check',
  "((ogrn IS NULL) OR ((ogrn)::text ~ '^[0-9]{13}$'::text))",
)
@Check(
  'customer_check3',
  "((customer_type = 'entrepreneur'::crm.customer_type) = ((ogrnip IS NOT NULL) AND (registered_address IS NOT NULL)))",
)
@Check(
  'customer_check4',
  "((customer_type = 'entrepreneur'::crm.customer_type) OR ((ogrnip IS NULL) AND (registered_address IS NULL) AND (NOT uses_npd)))",
)
@Check(
  'customer_ogrnip_check',
  "((ogrnip IS NULL) OR ((ogrnip)::text ~ '^[0-9]{15}$'::text))",
)
@Index('idx_customer_directory', { synchronize: false })
@Index('idx_customer_type', { synchronize: false })
@ForeignKey(() => UserEntity, ['createdBy'] as const, ['userId'] as const, {
  name: 'customer_created_by_fkey',
  onDelete: 'RESTRICT',
  onUpdate: 'NO ACTION',
})
export class CustomerEntity {
  @Column({
    name: 'investor_is_qualified',
    type: 'boolean',
    nullable: true,
    comment:
      'Manual qualification; NULL means not applicable to company customers.',
    default: false,
  })
  investorIsQualified: boolean | null;
  @Column({
    name: 'investor_qualified_on',
    type: 'date',
    nullable: true,
    comment: 'Business date of the current qualification.',
  })
  investorQualifiedOn: string | null;
  @Column({
    name: 'investor_assigned_by',
    type: 'integer',
    nullable: true,
    comment: 'Trusted administrator who last assigned the investor status.',
  })
  investorAssignedBy: number | null;
  @Column({
    name: 'investor_assigned_at',
    type: 'timestamptz',
    nullable: true,
    comment: 'Actual server time of the latest manual assignment.',
  })
  investorAssignedAt: Date | null;
  @Column({
    name: 'investor_source_attempt_id',
    type: 'uuid',
    nullable: true,
    comment: 'Evidence attempt belonging to this customer.',
  })
  investorSourceAttemptId: string | null;
  @Column({
    name: 'investor_next_attempt_number',
    type: 'integer',
    nullable: false,
    comment: 'Next permanent attempt number reserved under the customer lock.',
    default: 1,
  })
  investorNextAttemptNumber: number;
  @Column({
    name: 'investor_version',
    type: 'integer',
    nullable: false,
    comment:
      'Investor concurrency version; independent of the identity and KYC version.',
    default: 1,
  })
  investorVersion: number;

  @PrimaryGeneratedColumn('identity', {
    name: 'customer_id',
    comment: 'Customer id.',
    type: 'integer',
  })
  customerId: number;

  @Column({
    name: 'customer_type',
    comment: 'Customer type.',
    type: 'enum',
    enum: CUSTOMER_TYPES,
    enumName: 'customer_type',
    nullable: false,
  })
  customerType: (typeof CUSTOMER_TYPES)[number];

  @Column({
    name: 'email',
    comment: 'Email.',
    type: 'varchar',
    length: 254,
    nullable: false,
  })
  email: string;

  @Column({
    name: 'phone',
    comment: 'Phone.',
    type: 'varchar',
    length: 32,
    nullable: false,
  })
  phone: string;

  @Column({
    name: 'telegram',
    comment: 'Telegram.',
    type: 'varchar',
    length: 64,
    nullable: false,
  })
  telegram: string;

  @Column({
    name: 'inn',
    comment: 'Inn.',
    type: 'varchar',
    length: 12,
    nullable: false,
  })
  inn: string;

  @Column({
    name: 'company_name',
    comment: 'Company name.',
    type: 'varchar',
    length: 500,
    nullable: true,
  })
  companyName: string | null;

  @Column({
    name: 'short_name',
    comment: 'Short name.',
    type: 'varchar',
    length: 500,
    nullable: true,
  })
  shortName: string | null;

  @Column({
    name: 'kpp',
    comment: 'Kpp.',
    type: 'varchar',
    length: 9,
    nullable: true,
  })
  kpp: string | null;

  @Column({
    name: 'ogrn',
    comment: 'Ogrn.',
    type: 'varchar',
    length: 13,
    nullable: true,
  })
  ogrn: string | null;

  @Column({
    name: 'ogrnip',
    comment: 'Ogrnip.',
    type: 'varchar',
    length: 15,
    nullable: true,
  })
  ogrnip: string | null;

  @Column({
    name: 'legal_address',
    comment: 'Legal address.',
    type: 'varchar',
    length: 1000,
    nullable: true,
  })
  legalAddress: string | null;

  @Column({
    name: 'registration_place',
    comment: 'Registration place.',
    type: 'varchar',
    length: 1000,
    nullable: true,
  })
  registrationPlace: string | null;

  @Column({
    name: 'registered_address',
    comment: 'Registered residential address of the individual entrepreneur.',
    type: 'varchar',
    length: 1000,
    nullable: true,
  })
  registeredAddress: string | null;

  @Column({
    name: 'uses_npd',
    comment: 'Uses npd.',
    type: 'boolean',
    nullable: false,
    default: false,
  })
  usesNpd: boolean;

  @Column({
    name: 'version',
    comment: 'Version.',
    type: 'integer',
    nullable: false,
    default: 1,
  })
  version: number;

  @Column({
    name: 'created_by',
    comment: 'Authenticated employee who created this record.',
    type: 'integer',
    nullable: false,
  })
  createdBy: number;

  @CreateDateColumn({
    name: 'created_at',
    comment: 'Server creation time.',
    type: 'timestamptz',
    nullable: false,
  })
  createdAt: Date;

  @UpdateDateColumn({
    name: 'updated_at',
    comment: 'Last lifecycle update time.',
    type: 'timestamptz',
    nullable: false,
  })
  updatedAt: Date;

  @DeleteDateColumn({
    name: 'deleted_at',
    comment:
      'Soft-deletion time; retained rows are excluded from normal reads.',
    type: 'timestamptz',
    nullable: true,
  })
  deletedAt: Date | null;
}
