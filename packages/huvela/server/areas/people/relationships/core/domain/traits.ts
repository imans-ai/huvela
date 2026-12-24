/**
 * Relationship Kinds and Relationship Traits (ADR 0014 item 3). Pure.
 *
 * The kind is a closed core list; a Worker Category comes from the Country Pack and belongs to one
 * kind. Other areas never branch on kind or category: they read the traits, which are the kind's
 * defaults narrowed by the category. A category can only take a trait away, never grant one the
 * kind does not have, so a pack cannot give a contractor a payroll or a team.
 */

/** The core kinds (ADR 0014 item 3). Apprentice, domestic, intermittent and temporary are categories of `employee`. */
export const RELATIONSHIP_KINDS = ['employee', 'intern', 'officer', 'contractor', 'external_worker'] as const;
export type RelationshipKind = (typeof RELATIONSHIP_KINDS)[number];

/** What a relationship takes part in on a date. */
export interface RelationshipTraits {
  readonly onPayroll: boolean;
  readonly countsAsHeadcount: boolean;
  readonly tracksTime: boolean;
  readonly accruesLeave: boolean;
  readonly mayManage: boolean;
  readonly performance: boolean;
  readonly disciplinary: boolean;
}

export const TRAIT_KEYS = ['onPayroll', 'countsAsHeadcount', 'tracksTime', 'accruesLeave', 'mayManage', 'performance', 'disciplinary'] as const;
export type TraitKey = (typeof TRAIT_KEYS)[number];

/**
 * The defaults of each kind. An intern is paid a stipend and has a recess but is not employed, does
 * not manage and is outside disciplinary processes; an officer is paid and may manage but keeps no
 * time and accrues no leave; contractors and external workers take part in none of them (ADR 0014
 * item 4: no payroll, leave accrual, performance or disciplinary features, and they may not manage).
 */
export const KIND_TRAITS: Readonly<Record<RelationshipKind, RelationshipTraits>> = {
  employee: { onPayroll: true, countsAsHeadcount: true, tracksTime: true, accruesLeave: true, mayManage: true, performance: true, disciplinary: true },
  intern: { onPayroll: true, countsAsHeadcount: false, tracksTime: true, accruesLeave: true, mayManage: false, performance: true, disciplinary: false },
  officer: { onPayroll: true, countsAsHeadcount: true, tracksTime: false, accruesLeave: false, mayManage: true, performance: false, disciplinary: false },
  contractor: { onPayroll: false, countsAsHeadcount: false, tracksTime: false, accruesLeave: false, mayManage: false, performance: false, disciplinary: false },
  external_worker: { onPayroll: false, countsAsHeadcount: false, tracksTime: false, accruesLeave: false, mayManage: false, performance: false, disciplinary: false },
};

/** What a Worker Category takes away from its kind's defaults (`false` only). */
export type TraitNarrowing = Readonly<Partial<Record<TraitKey, false>>>;

/** The traits of a kind narrowed by its category. A narrowing can only turn a trait off. */
export function resolveTraits(kind: RelationshipKind, narrowing: TraitNarrowing = {}): RelationshipTraits {
  const defaults = KIND_TRAITS[kind];
  const out: Record<TraitKey, boolean> = { ...defaults };
  for (const key of TRAIT_KEYS) {
    if (narrowing[key] === false) out[key] = false;
  }
  return out;
}

export const isRelationshipKind = (value: unknown): value is RelationshipKind => (RELATIONSHIP_KINDS as readonly unknown[]).includes(value);
