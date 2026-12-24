/**
 * Who a Round asks, and with which group values. Internal to the `rounds` group.
 *
 * - The Audience is the `audience` kernel's: a Round stores the version it defined, and at opening
 *   its members are the kernel's snapshot on that date. A draft (the preview) is evaluated on the
 *   same Relationship Predicates in memory, with the kernel's meaning: an OR of groups whose
 *   predicates hold for one relationship in force, plus listed Persons, minus exclusions, which win.
 * - One Admission per Person: their values come from the relationship chosen by kind (employee,
 *   officer, intern), then earliest start, then id, among those that matched. An anonymous Round
 *   never asks a contractor or an external worker.
 * - Group values are the coarsened codes of the chosen dimensions and nothing finer: the
 *   `unit_top` unit at the Round's level, the Reporting Group, the Legal Entity, the
 *   Establishment, the kind, the tenure band and the work arrangement; an unknown value is `null`.
 */
import type { AudienceDefinition } from '../../../kernel/audience';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { type RelationshipFacts, UNKNOWN, relationshipFacts, relationshipMatches } from '../../../kernel/people-port';
import type { LocalDate } from '../../../kernel/time';
import { type GroupDimension, chooseRelationship, tenureBandOf } from './domain/rules';

/** A Person in scope, with the relationship their group values come from. */
export interface InScope {
  readonly personId: Id;
  readonly facts: RelationshipFacts;
}

/** The kinds an anonymous Round never asks. */
const NOT_ANONYMOUS: readonly string[] = ['contractor', 'external_worker'];

function byPerson(rows: readonly RelationshipFacts[]): Map<Id, RelationshipFacts[]> {
  const map = new Map<Id, RelationshipFacts[]>();
  for (const row of rows) map.set(row.personId, [...(map.get(row.personId) ?? []), row]);
  return map;
}

/**
 * The members of a definition on a date and, for each, the relationships through which they
 * matched. `only` restricts the answer to these Persons (the kernel's snapshot of a stored version).
 */
export async function membersOf(ctx: OperationContext, definition: AudienceDefinition, on: LocalDate, only?: readonly Id[]): Promise<Map<Id, RelationshipFacts[]>> {
  const candidates = new Set<Id>(only ?? definition.persons);
  if (!only) {
    for (const group of definition.groups) {
      for (const item of await relationshipFacts(ctx, { on, predicates: group })) candidates.add(item.personId);
    }
  }
  if (candidates.size === 0) return new Map();
  const facts = byPerson(await relationshipFacts(ctx, { on, personIds: [...candidates].sort() }));
  const listed = new Set(definition.persons);
  const excludedPersons = new Set(definition.exclusions.persons);
  const members = new Map<Id, RelationshipFacts[]>();
  for (const [personId, rows] of [...facts.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    if (excludedPersons.has(personId)) continue;
    if (rows.some(row => definition.exclusions.groups.some(group => relationshipMatches(group, row, on)))) continue;
    const through = listed.has(personId) ? rows : rows.filter(row => definition.groups.some(group => relationshipMatches(group, row, on)));
    // A Person of the kernel's snapshot matched: keep all their relationships if none is named.
    if (through.length > 0) members.set(personId, through);
    else if (only) members.set(personId, rows);
  }
  return members;
}

/** Those in scope of a Round: one relationship each, never a contractor's in an anonymous Round. */
export function inScopeOf(members: ReadonlyMap<Id, readonly RelationshipFacts[]>, anonymous: boolean): InScope[] {
  const scope: InScope[] = [];
  for (const [personId, rows] of members) {
    const allowed = anonymous ? rows.filter(row => !NOT_ANONYMOUS.includes(row.kind)) : rows;
    const chosen = chooseRelationship(allowed);
    if (chosen) scope.push({ personId, facts: chosen });
  }
  return scope;
}

/** Where a person sits in the unit tree at the Round's level: their `unit_top` unit and its child above them. */
export function placementOf(facts: RelationshipFacts, unitLevel: number): { unitTop: Id | null; child: Id | null } {
  if (facts.unitLine === UNKNOWN) return { unitTop: null, child: null };
  const fromRoot = [...facts.unitLine].reverse();
  return { unitTop: fromRoot[unitLevel] ?? null, child: fromRoot[unitLevel + 1] ?? null };
}

/** The group values of one admitted person for the chosen dimensions. */
export function groupValuesOf(input: {
  readonly facts: RelationshipFacts;
  readonly dimensions: readonly GroupDimension[];
  readonly unitLevel: number;
  readonly on: LocalDate;
  readonly reportingGroup: string | null;
}): Record<string, string | null> {
  const { facts } = input;
  const known = <T extends string>(value: T | null | typeof UNKNOWN): T | null => (value === UNKNOWN ? null : value);
  const values: Record<GroupDimension, string | null> = {
    unit_top: placementOf(facts, input.unitLevel).unitTop,
    reporting_group: input.reportingGroup,
    legal_entity: facts.legalEntityId,
    establishment: known(facts.establishmentId),
    relationship_kind: NOT_ANONYMOUS.includes(facts.kind) ? null : facts.kind,
    tenure_band: tenureBandOf(facts.serviceFrom, input.on),
    work_arrangement: known(facts.arrangement),
  };
  return Object.fromEntries(input.dimensions.map(dimension => [dimension, values[dimension]]));
}
