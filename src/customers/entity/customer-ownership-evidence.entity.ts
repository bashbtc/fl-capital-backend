import {
  Column,
  DeleteDateColumn,
  Entity,
  ForeignKey,
  PrimaryColumn,
  Unique,
} from 'typeorm';
import { DocumentFileEntity } from '../../documents/entity/document-file.entity.js';
import { CustomerOwnershipRevisionEntity } from './customer-ownership-revision.entity.js';

@Entity({
  schema: 'crm',
  name: 'customer_ownership_evidence',
  comment:
    'Immutable links to the originals supporting one version of an ownership structure.',
})
@Unique('uq_customer_ownership_evidence', [
  'customerId',
  'revision',
  'documentFileId',
])
@ForeignKey(
  () => CustomerOwnershipRevisionEntity,
  ['customerId', 'revision'],
  ['customerId', 'revision'],
  { name: 'fk_customer_ownership_evidence_revision', onDelete: 'RESTRICT' },
)
@ForeignKey(
  () => DocumentFileEntity,
  ['customerId', 'documentFileId'],
  ['customerId', 'documentFileId'],
  { name: 'fk_customer_ownership_evidence_file', onDelete: 'RESTRICT' },
)
export class CustomerOwnershipEvidenceEntity {
  @PrimaryColumn({
    type: 'uuid',
    default: () => 'uuidv7()',
    name: 'customer_ownership_evidence_id',
    comment: 'Opaque ID of the revision-to-original link.',
  })
  customerOwnershipEvidenceId: string;

  @Column({
    name: 'customer_id',
    type: 'integer',
    comment: 'Owning customer common to both the revision and the original.',
  })
  customerId: number;

  @Column({
    name: 'revision',
    type: 'integer',
    comment: 'Number of the revision within its customer.',
  })
  revision: number;

  @Column({
    name: 'document_file_id',
    type: 'uuid',
    comment: 'Exact original file linked to the revision.',
  })
  documentFileId: string;

  @DeleteDateColumn({
    name: 'deleted_at',
    type: 'timestamptz',
    nullable: true,
    comment: 'Soft-deletion marker for the evidence link.',
  })
  deletedAt: Date | null;
}
