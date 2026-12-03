import {
  Check,
  Column,
  CreateDateColumn,
  DeleteDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  Unique,
  UpdateDateColumn,
} from 'typeorm';
@Entity({
  schema: 'crm',
  name: 'country',
  comment:
    'Country reference with Russian labels and international calling codes; existing identity snapshots retain their original text.',
})
@Unique('country_code_key', ['code'])
@Check('country_code_check', "code ~ '^[A-Z]{2}$'")
@Check(
  'country_calling_code_check',
  "calling_code IS NULL OR calling_code ~ '^[1-9][0-9]{0,2}$'",
)
export class CountryEntity {
  @PrimaryGeneratedColumn('identity', {
    name: 'country_id',
    type: 'smallint',
    comment: 'Country reference id.',
  })
  countryId: number;
  @Column({
    name: 'code',
    type: 'char',
    length: 2,
    comment: 'Stable ISO 3166-1 alpha-2 code.',
  })
  code: string;
  @Column({
    name: 'name',
    type: 'varchar',
    length: 100,
    comment: 'Russian country display name.',
  })
  name: string;
  @Column({
    name: 'calling_code',
    type: 'varchar',
    length: 3,
    nullable: true,
    comment:
      'International calling code without plus; nullable when no geographic calling code is assigned.',
  })
  callingCode: string | null;
  @Column({
    name: 'enabled',
    type: 'boolean',
    default: true,
    comment: 'Whether the country is offered for new selections.',
  })
  enabled: boolean;
  @CreateDateColumn({
    name: 'created_at',
    type: 'timestamptz',
    comment: 'Server creation time.',
  })
  createdAt: Date;
  @UpdateDateColumn({
    name: 'updated_at',
    type: 'timestamptz',
    comment: 'Last reference update time.',
  })
  updatedAt: Date;
  @DeleteDateColumn({
    name: 'deleted_at',
    type: 'timestamptz',
    nullable: true,
    comment: 'Soft-deletion time; normal reads exclude deleted references.',
  })
  deletedAt: Date | null;
}
