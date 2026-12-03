import {
  Check,
  Unique,
  Column,
  PrimaryGeneratedColumn,
  CreateDateColumn,
  UpdateDateColumn,
  DeleteDateColumn,
  Entity,
} from 'typeorm';

@Entity({
  schema: 'crm',
  name: 'identity_document_type',
  comment:
    'Identity document reference types; admissibility requires a review.',
})
@Check('identity_document_type_code_check', "(btrim((code)::text) <> ''::text)")
@Check('identity_document_type_name_check', "(btrim((name)::text) <> ''::text)")
@Unique('identity_document_type_code_key', ['code'])
export class IdentityDocumentTypeEntity {
  @PrimaryGeneratedColumn('identity', {
    name: 'identity_document_type_id',
    comment: 'Identity document type id.',
    type: 'integer',
  })
  identityDocumentTypeId: number;

  @Column({
    name: 'code',
    comment: 'Code.',
    type: 'varchar',
    length: 50,
    nullable: false,
  })
  code: string;

  @Column({
    name: 'name',
    comment: 'Name.',
    type: 'varchar',
    length: 200,
    nullable: false,
  })
  name: string;

  @Column({
    name: 'enabled',
    comment: 'Enabled.',
    type: 'boolean',
    nullable: false,
    default: true,
  })
  enabled: boolean;

  @Column({
    name: 'rules_version',
    comment: 'Rules version.',
    type: 'integer',
    nullable: false,
    default: 1,
  })
  rulesVersion: number;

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
