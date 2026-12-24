/**
 * Where a Person's record stands after their relationships end (ADR 0011), pure. The same answer is
 * computed at read time and by the due work that records it in the Processing Registry, so a
 * stalled tick never leaves a record in ordinary use longer than the rules say.
 *
 * - `active`: a relationship is in force, still to start, or a draft; or the Person never had one.
 * - `ended`: from the day after the last day of the last relationship. The profile, the opt-in
 *   Directory fields, the emergency contacts and the Voluntary Self-identification leave ordinary
 *   use at once (`AT_END`); the rest stays in ordinary HR use for the operational window, for final
 *   pay and filing corrections.
 * - `restricted`: once the operational window has run (`windowDays` after the last day). The rest
 *   of the record (`AFTER_WINDOW`) is retained-restricted: out of search, lists and the Person
 *   Record, readable only with `huvela.people.retained_read` and a logged reason, until the
 *   Processing Registry proposes it for disposal at the end of its retention.
 *
 * A cancelled relationship never started and counts as no relationship: a cancelled pre-hire is
 * restricted at cancellation. A rehire (a relationship in force or to start again) makes the record
 * `active` again. The periods are defaults listed for specialist validation.
 */
import { LocalDate } from '../../../../../kernel/time';

/** The default operational window, in days after the last day (a policy default, not law). */
export const DEFAULT_OPERATIONAL_WINDOW_DAYS = 180;

/** Processing activities that leave ordinary use the day after the last relationship ends. */
export const AT_END = ['people.profile', 'people.emergency_contacts', 'people.self_identification'] as const;

/**
 * Processing activities that become retained-restricted after the operational window. The first
 * group is kept per Legal Entity (restricted when the Person has nothing left with that entity);
 * the second is the Person's own data (restricted when nothing is left anywhere).
 */
export const AFTER_WINDOW_PER_ENTITY = ['people.personnel_record', 'people.classification_review', 'people.statutory_declarations', 'people.quota_eligibility'] as const;
export const AFTER_WINDOW_PERSON = [
  'people.civil_identity', 'people.identifiers', 'people.contact_address', 'people.dependants', 'people.change_requests', 'people.directory_publication', 'people.merges',
] as const;

export const LIFECYCLE_STAGES = ['active', 'ended', 'restricted'] as const;
export type LifecycleStage = (typeof LIFECYCLE_STAGES)[number];

/** A relationship as the stage reads it. */
export interface StageRelationship {
  readonly recordState: 'draft' | 'confirmed' | 'cancelled';
  /** The last day (inclusive), or `null` while open-ended. */
  readonly end: LocalDate | null;
}

export interface StageView {
  readonly stage: LifecycleStage;
  /** The last day of the last relationship, when every one has ended. */
  readonly lastDay: LocalDate | null;
  /** The first day the rest of the record is restricted (the day after the window), when every relationship has ended. */
  readonly restrictedFrom: LocalDate | null;
}

/** Whether a relationship keeps its record in ordinary use on `on`: a draft, or confirmed and not past the window. */
export function inUse(relationship: StageRelationship, on: LocalDate, windowDays: number): boolean {
  if (relationship.recordState === 'cancelled') return false;
  if (relationship.end === null) return true;
  return LocalDate.compare(LocalDate.addDays(relationship.end, windowDays), on) >= 0;
}

/**
 * The stage of a set of relationships (a Person's, or a Person's with one Legal Entity) on a date.
 * A Person with no relationship at all is `active`: nothing ended (a candidate's record follows
 * recruiting's rule).
 */
export function stageOn(relationships: readonly StageRelationship[], on: LocalDate, windowDays: number): StageView {
  if (relationships.length === 0) return { stage: 'active', lastDay: null, restrictedFrom: null };
  const counted = relationships.filter(relationship => relationship.recordState !== 'cancelled');
  if (counted.some(relationship => relationship.end === null)) return { stage: 'active', lastDay: null, restrictedFrom: null };
  const ends = counted.map(relationship => relationship.end as LocalDate).sort(LocalDate.compare);
  const lastDay = ends.at(-1) ?? null;
  if (lastDay === null) return { stage: 'restricted', lastDay: null, restrictedFrom: null };
  const restrictedFrom = LocalDate.addDays(lastDay, windowDays + 1);
  if (LocalDate.compare(on, lastDay) <= 0) return { stage: 'active', lastDay, restrictedFrom };
  return { stage: LocalDate.compare(on, restrictedFrom) >= 0 ? 'restricted' : 'ended', lastDay, restrictedFrom };
}

/** The processing activities out of ordinary use at a stage. */
export function activitiesOutOfUse(stage: LifecycleStage): readonly string[] {
  if (stage === 'active') return [];
  if (stage === 'ended') return AT_END;
  return [...AT_END, ...AFTER_WINDOW_PER_ENTITY, ...AFTER_WINDOW_PERSON];
}

/** Whether a new relationship in force on `on` reactivates a record at `stage`: always, when it ended or was restricted. */
export function reactivates(stage: LifecycleStage, relationship: StageRelationship, on: LocalDate): boolean {
  if (stage === 'active' || relationship.recordState === 'cancelled') return false;
  return relationship.end === null || LocalDate.compare(relationship.end, on) >= 0;
}
