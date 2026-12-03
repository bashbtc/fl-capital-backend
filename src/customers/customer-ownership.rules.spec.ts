import { randomUUID } from 'node:crypto';
import { normalizeOwnership } from './customer-ownership.rules.js';
import type { OwnershipSnapshotDto } from './dto/customer-ownership.dto.js';

function fixture() {
  const parent = randomUUID(),
    person = randomUUID(),
    direct = randomUUID(),
    indirect = randomUUID(),
    holding = randomUUID();
  const snapshot: OwnershipSnapshotDto = {
    parties: [
      {
        id: parent,
        kind: 'company',
        name: 'Холдинг',
        registrationCountry: 'RU',
      },
      { id: person, kind: 'person', name: 'Иван Петров' },
    ],
    relationships: [
      {
        id: direct,
        kind: 'equity',
        companyId: 'root',
        ownerId: person,
        share: '40.0000',
      },
      {
        id: holding,
        kind: 'equity',
        companyId: 'root',
        ownerId: parent,
        share: '60',
      },
      {
        id: indirect,
        kind: 'equity',
        companyId: parent,
        ownerId: person,
        share: null,
      },
    ],
    beneficiaries: [
      {
        partyId: person,
        basis: 'По цепочке',
        relationshipIds: [direct, indirect],
      },
    ],
    evidence: [],
  };
  return { snapshot, parent, person, direct, indirect, holding };
}

describe('normalizeOwnership', () => {
  it('canonicalizes order and decimal representation without duplicating a shared person', () => {
    const { snapshot, direct } = fixture();
    const canonical = normalizeOwnership(snapshot);
    expect(canonical.parties).toHaveLength(2);
    expect(
      canonical.relationships.find((row) => row.id === direct)?.share,
    ).toBe('40');
    expect(
      canonical.relationships.find((row) => row.share === null),
    ).toBeDefined();
    const reordered = structuredClone(snapshot);
    reordered.parties.reverse();
    reordered.relationships.reverse();
    expect(normalizeOwnership(reordered)).toEqual(canonical);
  });

  it('uses fixed decimal arithmetic and rejects a total greater than 100', () => {
    const { snapshot } = fixture();
    snapshot.relationships[0]!.share = '40.0001';
    expect(() => normalizeOwnership(snapshot)).toThrow(
      expect.objectContaining({ code: 'ownership_share_total_invalid' }),
    );
  });

  it('does not add non-equity control to equity totals', () => {
    const { snapshot, person } = fixture();
    snapshot.relationships.push({
      id: randomUUID(),
      companyId: 'root',
      ownerId: person,
      kind: 'control',
      share: null,
      basis: 'Договор',
    });
    expect(normalizeOwnership(snapshot).relationships).toHaveLength(4);
  });

  it('rejects a cycle reachable from the company', () => {
    const { snapshot, parent } = fixture();
    const other = randomUUID();
    snapshot.parties.push({
      id: other,
      kind: 'company',
      name: 'Другая организация',
      registrationCountry: 'RU',
    });
    snapshot.relationships.push(
      {
        id: randomUUID(),
        kind: 'equity',
        companyId: parent,
        ownerId: other,
        share: null,
      },
      {
        id: randomUUID(),
        kind: 'equity',
        companyId: other,
        ownerId: parent,
        share: null,
      },
    );
    expect(() => normalizeOwnership(snapshot)).toThrow(
      expect.objectContaining({ code: 'ownership_cycle' }),
    );
  });

  it('rejects links to unknown nodes and unrelated evidence targets', () => {
    const { snapshot } = fixture();
    snapshot.evidence.push({
      fileId: randomUUID(),
      partyIds: [],
      relationshipIds: [randomUUID()],
    });
    expect(() => normalizeOwnership(snapshot)).toThrow(
      expect.objectContaining({
        code: 'ownership_structure_invalid',
        issues: [{ field: 'evidence.0.relationshipIds', code: 'invalid' }],
      }),
    );
    snapshot.evidence = [];
    snapshot.relationships[0]!.ownerId = randomUUID();
    expect(() => normalizeOwnership(snapshot)).toThrow(
      expect.objectContaining({
        code: 'ownership_structure_invalid',
        issues: [{ field: 'relationships.0.ownerId', code: 'invalid' }],
      }),
    );
  });
});
