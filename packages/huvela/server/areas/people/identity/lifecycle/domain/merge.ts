/**
 * The rules of a merge of two Persons, pure: when it is refused, and which of the absorbed Person's
 * Identifiers move to the survivor.
 *
 * A merge joins two records of the same human. It is refused when it would join two humans: two
 * Identifiers of the same unique scheme and issuing country with different values, or two Persons
 * that each sign in as a Host User. It is also refused for a Person merged already (a tombstone
 * absorbs nothing and is absorbed once) and for a Person with itself.
 */

/** An Identifier in force (not corrected) of one side. */
export interface MergeIdentifier {
  readonly id: string;
  readonly scheme: string;
  readonly issuingCountry: string;
  readonly value: string;
  /** Whether the scheme is unique per Organization. */
  readonly unique: boolean;
}

export interface MergeSide {
  readonly personId: string;
  /** Set when a merge absorbed this Person already. */
  readonly mergedIntoId: string | null;
  /** Whether a Host User is linked to the Person now. */
  readonly linked: boolean;
  readonly identifiers: readonly MergeIdentifier[];
}

export const MERGE_REFUSALS = ['same_person', 'already_merged', 'identifier_conflict', 'both_linked'] as const;
export type MergeRefusalRule = (typeof MERGE_REFUSALS)[number];

export interface MergeRefusal {
  readonly rule: MergeRefusalRule;
  /** For `identifier_conflict`: the schemes in conflict (`cpf:BR`), never a value. */
  readonly schemes?: readonly string[];
}

const schemeKey = (identifier: Pick<MergeIdentifier, 'scheme' | 'issuingCountry'>) => `${identifier.scheme}:${identifier.issuingCountry}`;

/** Why a merge of `absorbed` into `survivor` is refused, in a stable order; empty when it may go ahead. */
export function mergeRefusals(survivor: MergeSide, absorbed: MergeSide): MergeRefusal[] {
  if (survivor.personId === absorbed.personId) return [{ rule: 'same_person' }];
  const refusals: MergeRefusal[] = [];
  if (survivor.mergedIntoId !== null || absorbed.mergedIntoId !== null) refusals.push({ rule: 'already_merged' });
  const kept = new Map<string, Set<string>>();
  for (const identifier of survivor.identifiers.filter(item => item.unique)) {
    const values = kept.get(schemeKey(identifier)) ?? new Set<string>();
    values.add(identifier.value);
    kept.set(schemeKey(identifier), values);
  }
  const conflicts = new Set<string>();
  for (const identifier of absorbed.identifiers.filter(item => item.unique)) {
    const values = kept.get(schemeKey(identifier));
    if (values && !values.has(identifier.value)) conflicts.add(schemeKey(identifier));
  }
  if (conflicts.size > 0) refusals.push({ rule: 'identifier_conflict', schemes: [...conflicts].sort() });
  if (survivor.linked && absorbed.linked) refusals.push({ rule: 'both_linked' });
  return refusals;
}

/**
 * Which of the absorbed Person's Identifiers move to the survivor: every one but those the survivor
 * holds already with the same scheme, country and value, which stay on the absorbed Person's
 * tombstone as its history.
 */
export function identifiersToMove(survivor: readonly MergeIdentifier[], absorbed: readonly MergeIdentifier[]): string[] {
  const held = new Set(survivor.map(identifier => `${schemeKey(identifier)}:${identifier.value}`));
  return absorbed.filter(identifier => !held.has(`${schemeKey(identifier)}:${identifier.value}`)).map(identifier => identifier.id);
}
