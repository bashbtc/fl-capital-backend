import { findSoftDeletionViolations } from './check-soft-deletion.js';

describe('findSoftDeletionViolations', () => {
  it.each([
    ['repository.delete({ id })', '.delete()'],
    ['entity.remove()', '.remove()'],
    ['manager.query(`DELETE FROM auth.user`)', 'physically delete'],
    [`@ManyToOne(() => User, { onDelete: 'CASCADE' })`, 'NO ACTION'],
    [`@OneToMany(() => Item, { orphanedRowAction: 'delete' })`, 'orphan'],
    [`@OneToMany(() => Item, { cascade: ['insert', 'remove'] })`, 'cascades'],
  ])('rejects %s', (source, message) => {
    expect(findSoftDeletionViolations(source, 'fixture.ts')).toEqual([
      expect.objectContaining({ message: expect.stringContaining(message) }),
    ]);
  });

  it('allows HTTP decorators and guarded soft deletion', () => {
    const source = `
      @Delete(':id')
      async retire(): Promise<void> {
        await repository.softDelete({ id, deletedAt: IsNull() });
        await repository.update({ id, deletedAt: IsNull() }, { deletedAt });
      }
      @ManyToOne(() => User, { onDelete: 'NO ACTION' })
      user: User;
    `;

    expect(findSoftDeletionViolations(source, 'fixture.ts')).toEqual([]);
  });
});
