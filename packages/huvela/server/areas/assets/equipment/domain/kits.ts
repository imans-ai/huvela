/**
 * Kit resolution: which Kits apply to a relationship's facts, and the additive merge of their
 * lines. Every matching Kit applies; a line repeated by two Kits keeps the higher quantity (Asset
 * Types) or the higher level (Work Resources), and remembers every Kit it came from. Predicates are
 * closed and conjunctive inside a Kit: an empty list places no condition. A fact that is `unknown`
 * makes a predicate that needs it unresolved: the Kit is offered with a flag, never silently
 * dropped and never silently applied.
 */
import type { Id } from '../../../../kernel/ids';

/** The relationship kinds and work arrangements a Kit may name (the people area's vocabularies, as codes). */
export interface KitPredicates {
  readonly legalEntityIds: readonly Id[];
  readonly establishmentIds: readonly Id[];
  readonly workLocationIds: readonly Id[];
  /** Units whose subtree the relationship's unit must be in. */
  readonly unitIds: readonly Id[];
  readonly jobIds: readonly Id[];
  readonly arrangements: readonly string[];
  readonly relationshipKinds: readonly string[];
  readonly workerCategories: readonly string[];
}

export const NO_PREDICATES: KitPredicates = Object.freeze({
  legalEntityIds: [],
  establishmentIds: [],
  workLocationIds: [],
  unitIds: [],
  jobIds: [],
  arrangements: [],
  relationshipKinds: [],
  workerCategories: [],
});

/**
 * The facts of one relationship on a date, as the Kit predicates read them. `unknown` where the
 * people area holds no row for the date. `unitsInScope` is the relationship's unit and every unit
 * above it, so a subtree predicate is a membership test.
 */
export interface KitFacts {
  readonly legalEntityId: Id;
  readonly establishmentId: Id | 'unknown';
  readonly workLocationId: Id | null | 'unknown';
  readonly unitsInScope: readonly Id[] | 'unknown';
  readonly jobId: Id | 'unknown';
  readonly arrangement: string | 'unknown';
  readonly relationshipKind: string;
  readonly workerCategory: string;
}

export type KitMatch = 'match' | 'no_match' | 'unresolved';

function test<T>(wanted: readonly T[], actual: T | 'unknown' | null): KitMatch {
  if (wanted.length === 0) return 'match';
  if (actual === 'unknown') return 'unresolved';
  if (actual === null) return 'no_match';
  return wanted.includes(actual) ? 'match' : 'no_match';
}

/** A unit-subtree predicate: the relationship's unit, or a unit above it, is one of the Kit's units. */
function testUnits(wanted: readonly Id[], scope: readonly Id[] | 'unknown'): KitMatch {
  if (wanted.length === 0) return 'match';
  if (scope === 'unknown') return 'unresolved';
  return wanted.some(unitId => scope.includes(unitId)) ? 'match' : 'no_match';
}

/** Whether a Kit's predicates hold for the facts: every predicate must match; any unresolved one makes it unresolved. */
export function matchKit(predicates: KitPredicates, facts: KitFacts): KitMatch {
  const results: KitMatch[] = [
    test(predicates.legalEntityIds, facts.legalEntityId),
    test(predicates.establishmentIds, facts.establishmentId),
    test(predicates.workLocationIds, facts.workLocationId),
    testUnits(predicates.unitIds, facts.unitsInScope),
    test(predicates.jobIds, facts.jobId),
    test(predicates.arrangements, facts.arrangement),
    test(predicates.relationshipKinds, facts.relationshipKind),
    test(predicates.workerCategories, facts.workerCategory),
  ];
  if (results.includes('no_match')) return 'no_match';
  if (results.includes('unresolved')) return 'unresolved';
  return 'match';
}

/** A Kit line: an Asset Type with a quantity, or a Work Resource with a level. */
export type KitLine
  = | { readonly kind: 'asset_type'; readonly assetTypeId: Id; readonly quantity: number }
    | { readonly kind: 'work_resource'; readonly workResourceId: Id; readonly level: string };

export interface KitDefinition {
  readonly id: Id;
  readonly name: string;
  readonly predicates: KitPredicates;
  readonly lines: readonly (KitLine & { readonly id: Id })[];
}

/** One merged line with the Kits it came from (provenance) and whether any of them is unresolved. */
export type ResolvedLine
  = | { readonly kind: 'asset_type'; readonly assetTypeId: Id; readonly quantity: number; readonly kitLineIds: readonly Id[]; readonly kitIds: readonly Id[]; readonly unresolved: boolean }
    | { readonly kind: 'work_resource'; readonly workResourceId: Id; readonly level: string; readonly kitLineIds: readonly Id[]; readonly kitIds: readonly Id[]; readonly unresolved: boolean };

export interface KitResolution {
  readonly kits: readonly { readonly id: Id; readonly name: string; readonly match: KitMatch }[];
  readonly lines: readonly ResolvedLine[];
}

/**
 * Merges the matching Kits (and the unresolved ones, flagged) into one list of lines. A level is
 * compared by its position in the Work Resource's ordered levels (`levelRank`); an unknown level
 * ranks lowest.
 */
export function resolveKits(kits: readonly KitDefinition[], facts: KitFacts, levelRank: (workResourceId: Id, level: string) => number): KitResolution {
  const evaluated = kits.map(kit => ({ kit, match: matchKit(kit.predicates, facts) }));
  const lines = new Map<string, ResolvedLine>();
  for (const { kit, match } of evaluated) {
    if (match === 'no_match') continue;
    const unresolved = match === 'unresolved';
    for (const line of kit.lines) {
      const key = line.kind === 'asset_type' ? `t:${line.assetTypeId}` : `r:${line.workResourceId}`;
      const found = lines.get(key);
      if (!found) {
        lines.set(key, line.kind === 'asset_type'
          ? { kind: 'asset_type', assetTypeId: line.assetTypeId, quantity: line.quantity, kitLineIds: [line.id], kitIds: [kit.id], unresolved }
          : { kind: 'work_resource', workResourceId: line.workResourceId, level: line.level, kitLineIds: [line.id], kitIds: [kit.id], unresolved });
        continue;
      }
      const kitLineIds = [...found.kitLineIds, line.id];
      const kitIds = found.kitIds.includes(kit.id) ? found.kitIds : [...found.kitIds, kit.id];
      const stillUnresolved = found.unresolved && unresolved;
      if (found.kind === 'asset_type' && line.kind === 'asset_type') {
        lines.set(key, { ...found, quantity: Math.max(found.quantity, line.quantity), kitLineIds, kitIds, unresolved: stillUnresolved });
      }
      else if (found.kind === 'work_resource' && line.kind === 'work_resource') {
        const higher = levelRank(line.workResourceId, line.level) > levelRank(found.workResourceId, found.level) ? line.level : found.level;
        lines.set(key, { ...found, level: higher, kitLineIds, kitIds, unresolved: stillUnresolved });
      }
    }
  }
  return {
    kits: evaluated.map(({ kit, match }) => ({ id: kit.id, name: kit.name, match })),
    lines: [...lines.values()],
  };
}

/** What a move proposes per line (`assets.reconcile_kit`): keep, return, add, or carry over to a new relationship. */
export type ReconcileAction = 'keep' | 'return' | 'add' | 'carry_over';

export interface HeldLine {
  readonly custodyId: Id;
  readonly assetTypeId: Id;
  readonly quantity: number;
}

export interface ReconcileProposal {
  readonly action: ReconcileAction;
  readonly assetTypeId: Id;
  readonly quantity: number;
  readonly custodyId: Id | null;
}

/**
 * Compares what a relationship holds with the Asset Type lines of the Kits for its new facts. A
 * held type the new Kits still ask for is kept (or carried over when the move changes the
 * relationship, a transfer between Legal Entities); a held type they no longer ask for is proposed
 * for return; a missing or short line is proposed as an addition. A person confirms every line.
 */
export function reconcile(held: readonly HeldLine[], wanted: readonly ResolvedLine[], options: { readonly newRelationship: boolean }): ReconcileProposal[] {
  const proposals: ReconcileProposal[] = [];
  const wantedTypes = new Map<Id, number>();
  for (const line of wanted) if (line.kind === 'asset_type') wantedTypes.set(line.assetTypeId, line.quantity);
  const heldTotals = new Map<Id, number>();
  for (const line of held) {
    heldTotals.set(line.assetTypeId, (heldTotals.get(line.assetTypeId) ?? 0) + line.quantity);
    const keep = wantedTypes.has(line.assetTypeId);
    proposals.push({ action: keep ? (options.newRelationship ? 'carry_over' : 'keep') : 'return', assetTypeId: line.assetTypeId, quantity: line.quantity, custodyId: line.custodyId });
  }
  for (const [assetTypeId, quantity] of wantedTypes) {
    const missing = quantity - (heldTotals.get(assetTypeId) ?? 0);
    if (missing > 0) proposals.push({ action: 'add', assetTypeId, quantity: missing, custodyId: null });
  }
  return proposals;
}
