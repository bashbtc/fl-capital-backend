import {
  Column,
  CreateDateColumn,
  DeleteDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  type Relation,
} from 'typeorm';
import { RefreshTokenFamilyEntity } from './refresh-token-family.entity.js';

@Entity({
  schema: 'auth',
  name: 'refresh_token',
  comment: 'Single-use rotations belonging to refresh-token families.',
})
export class RefreshTokenEntity {
  @PrimaryGeneratedColumn('increment', {
    name: 'refresh_token_id',
    type: 'integer',
    comment: 'Surrogate primary key for one refresh-token rotation.',
  })
  refreshTokenId: number;

  @Column({
    name: 'token_hash',
    type: 'varchar',
    length: 64,
    unique: true,
    comment: 'SHA-256-derived identifier of the opaque refresh token.',
  })
  tokenHash: string;

  @Index('idx_refresh_token_family_id')
  @Column({
    name: 'refresh_token_family_id',
    type: 'integer',
    comment: 'Refresh-token family that owns this rotation.',
  })
  refreshTokenFamilyId: number;

  @ManyToOne(() => RefreshTokenFamilyEntity, (family) => family.refreshTokens, {
    nullable: false,
    onDelete: 'NO ACTION',
  })
  @JoinColumn({ name: 'refresh_token_family_id' })
  family: Relation<RefreshTokenFamilyEntity>;

  @CreateDateColumn({
    name: 'created_at',
    type: 'timestamptz',
    comment: 'Time when this refresh-token rotation was created.',
  })
  createdAt: Date;

  @Column({
    name: 'expires_at',
    type: 'timestamptz',
    comment: 'Idle deadline for this refresh-token rotation.',
  })
  @Index('idx_refresh_token_active_expires_at', {
    where: '"deleted_at" IS NULL',
  })
  expiresAt: Date;

  @Column({
    name: 'used_at',
    type: 'timestamptz',
    nullable: true,
    comment: 'Time when this single-use refresh token was consumed.',
  })
  usedAt: Date | null;

  @DeleteDateColumn({
    name: 'deleted_at',
    type: 'timestamptz',
    nullable: true,
    comment: 'Time when the refresh-token rotation was soft-deleted.',
  })
  deletedAt: Date | null;
}
