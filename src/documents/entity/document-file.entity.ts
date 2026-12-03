import {
  Check,
  ForeignKey,
  Index,
  Unique,
  Column,
  PrimaryColumn,
  CreateDateColumn,
  UpdateDateColumn,
  DeleteDateColumn,
  Entity,
} from 'typeorm';
import {
  DOCUMENT_KINDS,
  DOCUMENT_STATES,
} from '../../customers/customer.types.js';
import { CustomerEntity } from '../../customers/entity/customer.entity.js';
import { UserEntity } from '../../users/entity/user.entity.js';
import { CustomerPersonEntity } from '../../customers/entity/customer-person.entity.js';
@Entity({
  schema: 'crm',
  name: 'document_file',
  comment:
    'Private original document objects and verification lifecycle metadata.',
})
@Check(
  'document_file_original_name_check',
  "(btrim((original_name)::text) <> ''::text)",
)
@Check(
  'document_file_mime_type_check',
  "(btrim((mime_type)::text) <> ''::text)",
)
@Check('document_file_sha256_check', "(btrim((sha256)::text) <> ''::text)")
@Check(
  'document_file_size_bytes_check',
  '((size_bytes > 0) AND (size_bytes <= 15728640))',
)
@Check(
  'document_file_sha256_check1',
  "((sha256)::text ~ '^[0-9a-f]{64}$'::text)",
)
@Check(
  'document_file_check',
  "((kind <> ALL (ARRAY['consent'::crm.document_kind, 'identity'::crm.document_kind, 'authority'::crm.document_kind])) OR (customer_person_id IS NOT NULL))",
)
@Check(
  'chk_document_file_ownership_scope',
  "kind::text <> 'ownership' OR customer_person_id IS NULL",
)
@Unique('uq_document_file_customer_file', ['customerId', 'documentFileId'])
@Unique('document_file_storage_key_key', ['storageKey'])
@Unique('document_file_customer_id_customer_person_id_document_file__key', [
  'documentFileId',
  'customerId',
  'customerPersonId',
])
@Index('idx_document_file_timeline', { synchronize: false })
@ForeignKey(
  () => CustomerEntity,
  ['customerId'] as const,
  ['customerId'] as const,
  {
    name: 'document_file_customer_id_fkey',
    onDelete: 'RESTRICT',
    onUpdate: 'NO ACTION',
  },
)
@ForeignKey(() => UserEntity, ['createdBy'] as const, ['userId'] as const, {
  name: 'document_file_created_by_fkey',
  onDelete: 'RESTRICT',
  onUpdate: 'NO ACTION',
})
@ForeignKey(
  () => CustomerPersonEntity,
  ['customerId', 'customerPersonId'] as const,
  ['customerId', 'customerPersonId'] as const,
  {
    name: 'document_file_customer_id_customer_person_id_fkey',
    onDelete: 'RESTRICT',
    onUpdate: 'NO ACTION',
  },
)
export class DocumentFileEntity {
  @PrimaryColumn({
    name: 'document_file_id',
    type: 'uuid',
    default: () => 'uuidv7()',
    comment: 'Document file id.',
  })
  documentFileId: string;

  @Column({
    name: 'customer_id',
    comment: 'Customer id.',
    type: 'integer',
    nullable: false,
  })
  customerId: number;

  @Column({
    name: 'customer_person_id',
    comment: 'Customer person id.',
    type: 'integer',
    nullable: true,
  })
  customerPersonId: number | null;

  @Column({
    name: 'kind',
    comment: 'Kind.',
    type: 'enum',
    enum: DOCUMENT_KINDS,
    enumName: 'document_kind',
    nullable: false,
  })
  kind: (typeof DOCUMENT_KINDS)[number];

  @Column({
    name: 'original_name',
    comment: 'Original name.',
    type: 'varchar',
    length: 255,
    nullable: false,
  })
  originalName: string;

  @Column({
    name: 'storage_key',
    comment: 'Storage key.',
    type: 'uuid',
    nullable: false,
  })
  storageKey: string;

  @Column({
    name: 'mime_type',
    comment: 'Mime type.',
    type: 'varchar',
    length: 100,
    nullable: false,
  })
  mimeType: string;

  @Column({
    name: 'size_bytes',
    comment: 'Size bytes.',
    type: 'integer',
    nullable: false,
  })
  sizeBytes: number;

  @Column({
    name: 'sha256',
    comment: 'Sha256.',
    type: 'varchar',
    length: 64,
    nullable: false,
  })
  sha256: string;

  @Column({
    name: 'state',
    comment: 'State.',
    type: 'enum',
    enum: DOCUMENT_STATES,
    enumName: 'document_state',
    nullable: false,
    default: 'pending_storage',
  })
  state: (typeof DOCUMENT_STATES)[number];

  @Column({
    name: 'storage_error',
    comment: 'Storage lifecycle error; never an antivirus verdict.',
    type: 'varchar',
    length: 200,
    nullable: true,
  })
  storageError: string | null;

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
