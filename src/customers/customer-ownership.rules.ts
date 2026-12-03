import { OwnershipError } from './customers-ownership.errors.js';
import type {
  OwnershipSnapshotDto,
  OwnershipRelationshipDto,
} from './dto/customer-ownership.dto.js';

type GraphEdge = OwnershipRelationshipDto;
const root = 'root';
const shareUnits = 10_000;
const oneHundredPercent = 100 * shareUnits;

function invalid(
  field: string,
  code: 'already_exists' | 'invalid' = 'invalid',
): never {
  throw new OwnershipError('ownership_structure_invalid', [{ field, code }]);
}

function sorted<T>(values: readonly T[], identifier: (item: T) => string): T[] {
  return values.toSorted((a, b) => identifier(a).localeCompare(identifier(b)));
}

function distinct(values: readonly string[], field: string): string[] {
  const normalized = values.map((id) => id.toLowerCase());
  if (new Set(normalized).size !== normalized.length)
    invalid(field, 'already_exists');
  return normalized.sort();
}

function shareToUnits(share: string): number {
  const [whole, fraction = ''] = share.split('.');
  return Number(whole) * shareUnits + Number(fraction.padEnd(4, '0'));
}

function canonicalShare(share: string): string {
  const [whole, fraction] = share.split('.');
  const decimals = fraction?.replace(/0+$/u, '');
  return decimals ? whole + '.' + decimals : whole!;
}

function reachableCount(edges: readonly GraphEdge[]): number {
  const outgoing = new Map<string, string[]>();
  for (const edge of edges) {
    const owners = outgoing.get(edge.companyId) ?? [];
    owners.push(edge.ownerId);
    outgoing.set(edge.companyId, owners);
  }
  const traversal = new Map<string, 'visiting' | 'visited'>();
  function visit(id: string) {
    if (traversal.get(id) === 'visiting')
      throw new OwnershipError('ownership_cycle', [
        { field: 'relationships', code: 'invalid' },
      ]);
    if (traversal.get(id) === 'visited') return;
    traversal.set(id, 'visiting');
    for (const next of outgoing.get(id) ?? []) visit(next);
    traversal.set(id, 'visited');
  }
  visit(root);
  return traversal.size;
}

function ancestorsOf(
  personId: string,
  incoming: ReadonlyMap<string, readonly GraphEdge[]>,
): Set<string> {
  const edges = new Set<string>();
  const visited = new Set<string>();
  const pending = [personId];
  for (const current of pending) {
    if (visited.has(current)) continue;
    visited.add(current);
    for (const edge of incoming.get(current) ?? []) {
      edges.add(edge.id);
      pending.push(edge.companyId);
    }
  }
  return edges;
}

/** One canonical protected snapshot. Row order and decimal spelling do not create revisions. */
export function normalizeOwnership(
  input: OwnershipSnapshotDto,
): OwnershipSnapshotDto {
  const partyKinds = new Map<string, string>();
  const parties = input.parties.map((party, index) => {
    const id = party.id.toLowerCase();
    if (partyKinds.has(id))
      invalid('parties.' + index + '.id', 'already_exists');
    if (party.kind === 'company' && !party.registrationCountry)
      throw new OwnershipError('ownership_structure_invalid', [
        {
          field: 'parties.' + index + '.registrationCountry',
          code: 'required',
        },
      ]);
    if (
      party.kind === 'person' &&
      (party.registrationCountry || party.registrationNumber)
    )
      invalid('parties.' + index + '.registrationCountry');
    partyKinds.set(id, party.kind);
    return {
      id,
      kind: party.kind,
      name: party.name,
      ...(party.registrationCountry
        ? { registrationCountry: party.registrationCountry }
        : {}),
      ...(party.registrationNumber
        ? { registrationNumber: party.registrationNumber }
        : {}),
    };
  });

  const keys = new Set<string>();
  const edgeIds = new Set<string>();
  const totals = new Map<string, number>();
  const incoming = new Map<string, GraphEdge[]>();
  const relationships = input.relationships.map((edge, index) => {
    const prefix = 'relationships.' + index + '.';
    const id = edge.id.toLowerCase();
    const companyId = edge.companyId.toLowerCase();
    const ownerId = edge.ownerId.toLowerCase();
    if (edgeIds.has(id)) invalid(prefix + 'id', 'already_exists');
    if (companyId !== root && partyKinds.get(companyId) !== 'company')
      invalid(prefix + 'companyId');
    if (!partyKinds.has(ownerId)) invalid(prefix + 'ownerId');
    const key = [companyId, ownerId, edge.kind].join('/');
    if (keys.has(key)) invalid(prefix + 'ownerId', 'already_exists');
    keys.add(key);
    edgeIds.add(id);
    if (edge.kind === 'control') {
      if (edge.share !== null) invalid(prefix + 'share');
      if (!edge.basis)
        throw new OwnershipError('ownership_structure_invalid', [
          { field: prefix + 'basis', code: 'required' },
        ]);
    }
    if (edge.share !== null) {
      const units = shareToUnits(edge.share);
      if (!(units > 0 && units <= oneHundredPercent)) invalid(prefix + 'share');
      const total = (totals.get(companyId) ?? 0) + units;
      if (total > oneHundredPercent)
        throw new OwnershipError('ownership_share_total_invalid', [
          { field: prefix + 'share', code: 'invalid' },
        ]);
      totals.set(companyId, total);
    }
    const row = {
      id,
      companyId,
      ownerId,
      kind: edge.kind,
      share: edge.share === null ? null : canonicalShare(edge.share),
      ...(edge.basis ? { basis: edge.basis } : {}),
    };
    const ancestors = incoming.get(ownerId) ?? [];
    ancestors.push(row);
    incoming.set(ownerId, ancestors);
    return row;
  });
  if (reachableCount(relationships) - 1 !== partyKinds.size) invalid('parties');

  const seenPeople = new Set<string>();
  const beneficiaries = input.beneficiaries.map((person, index) => {
    const prefix = 'beneficiaries.' + index + '.';
    const partyId = person.partyId.toLowerCase();
    if (partyKinds.get(partyId) !== 'person') invalid(prefix + 'partyId');
    if (seenPeople.has(partyId)) invalid(prefix + 'partyId', 'already_exists');
    seenPeople.add(partyId);
    const relationshipIds = distinct(
      person.relationshipIds,
      prefix + 'relationshipIds',
    );
    const ancestors = ancestorsOf(partyId, incoming);
    if (relationshipIds.some((id) => !ancestors.has(id)))
      invalid(prefix + 'relationshipIds');
    return { partyId, basis: person.basis, relationshipIds };
  });
  distinct(
    input.evidence.map((entry) => entry.fileId),
    'evidence',
  );
  const evidence = input.evidence.map((entry, index) => {
    const prefix = 'evidence.' + index + '.';
    const partyIds = distinct(entry.partyIds, prefix + 'partyIds');
    const relationshipIds = distinct(
      entry.relationshipIds,
      prefix + 'relationshipIds',
    );
    if (partyIds.some((id) => !partyKinds.has(id)))
      invalid(prefix + 'partyIds');
    if (relationshipIds.some((id) => !edgeIds.has(id)))
      invalid(prefix + 'relationshipIds');
    return { fileId: entry.fileId.toLowerCase(), partyIds, relationshipIds };
  });

  return {
    parties: sorted(parties, (party) => party.id),
    relationships: sorted(relationships, (edge) => edge.id),
    beneficiaries: sorted(beneficiaries, (person) => person.partyId),
    evidence: sorted(evidence, (item) => item.fileId),
    ...(input.notes ? { notes: input.notes } : {}),
  };
}
