/**
 * Ports declared by operation group `relationships/core` of the `people` area. Re-exported by the
 * area's `ports.ts`, the file Country Packs import.
 *
 * - The `people.relationship` Country Pack port, declared here in full: Worker Categories (kind,
 *   trait narrowing, required fields, one default per kind), contract types and their term rules,
 *   the numbering policy per kind, the term-ending lead time, and the functions `reviewMovement`,
 *   `validateChain` and `vetoNumberCorrection`. The `generic` implementation serves every pack that
 *   has not registered one ("records only"); the `br` pack implements it.
 * - The fact-group registry (`people.factGroups`, ADR 0015 item 1): every dated fact of a
 *   relationship is a group with a code, a Data Class, `validate`, `apply`, `read` and `preview`,
 *   written only by a Movement or an Import Run (`apply` takes either as its origin). This group
 *   registers `status` and `contract_terms`; `relationships/placement` the placement groups; other areas
 *   base pay and the work schedule.
 * - The absence overlay (`status` reports no absence until time off registers one) and role
 *   contributors (recruiting says a Person is a candidate).
 * - Confirmation checks: rules another group applies before a draft is confirmed (the requirements
 *   group refuses a confirmation that its completeness findings block).
 * - Cancellation objections: what another area knows that stops a started relationship being
 *   cancelled as a no-show (time recorded, a payroll run that includes it). Registered from
 *   composition files only; one objection refuses the cancellation.
 * - The hand-over to `journeys`: when `journeys` registers it, `/huvela/people/new` opens a Hiring
 *   Case for the Person it creates and the termination step opens an Offboarding Case instead of
 *   the termination Movement. Without it both pages behave as before.
 *
 * Registries are filled from composition files at boot; each `register*` returns its
 * unregistration, for tests.
 */
import type { DataClass } from '../../../../db/schema/columns';
import { type DatasetPin, definePort } from '../../../../kernel/country';
import type { CommandContext, OperationContext } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import type { Instant, LocalDate } from '../../../../kernel/time';
import type { Origin, TimelineReading } from '../../../../kernel/timeline';
import type { MovementReason, MovementType, ReasonClass } from './domain/movement-types';
import type { RelationshipKind, RelationshipTraits, TraitNarrowing } from './domain/traits';

export { RELATIONSHIP_KINDS, TRAIT_KEYS } from './domain/traits';
export type { RelationshipKind, RelationshipTraits, TraitKey, TraitNarrowing } from './domain/traits';
export { MOVEMENT_TYPES } from './domain/movement-types';
export type { MovementType } from './domain/movement-types';

// ---------------------------------------------------------------------------------------------
// The `people.relationship` pack port

/** One Worker Category of a pack (eSocial Tabela 01 in Brazil; one per kind in `generic`). */
export interface WorkerCategory {
  /** The pack's code, stored on the contract terms. */
  readonly code: string;
  readonly kind: RelationshipKind;
  readonly labelKey: string;
  /** What the category takes away from its kind's traits. */
  readonly narrows: TraitNarrowing;
  /** The contract-terms fields the category requires (`plannedEnd`, `externalPartyId`, `weeklyHours`). */
  readonly requiredFields: readonly string[];
  /** The category a relationship of its kind gets when none is chosen: exactly one per kind. */
  readonly default: boolean;
  /** The version of the official table the code comes from; `null` for a pack's own list. */
  readonly tableVersion: string | null;
  /** First and last fact date the category exists for; open when `null`. */
  readonly validFrom: LocalDate | null;
  readonly validTo: LocalDate | null;
}

export const CONTRACT_TYPES = ['indefinite', 'fixed_term'] as const;
export type ContractType = (typeof CONTRACT_TYPES)[number];

/** A contract type of a pack and its term rules; `subtype` is the pack's own (a trial, an internship). */
export interface ContractTypeRule {
  readonly type: ContractType;
  readonly subtype: string | null;
  readonly labelKey: string;
  /** The kinds it applies to. */
  readonly kinds: readonly RelationshipKind[];
  /** The longest term, extensions included; `null`: no limit. */
  readonly maxDuration: { readonly months?: number; readonly days?: number } | null;
  /** How many times it may be extended; `null`: no limit. */
  readonly maxExtensions: number | null;
  /** What it becomes when a limit is passed; `null`: nothing. */
  readonly convertsTo: ContractType | null;
  /** Whether the end date is the trigger of the term-ending worklist (trial, fixed term, internship, apprenticeship). */
  readonly watchEnd: boolean;
}

/** Which Registration Series a kind is numbered from: its Legal Entity's series, or none (no number at all). */
export type NumberingPolicy = Readonly<Record<RelationshipKind, 'series' | 'none'>>;

/**
 * Where a relationship works, as the pack's review reads it (for a transfer to another
 * municipality): the Work Location's own jurisdiction and address when it has one, else the
 * Establishment's, on the effective date. A part nobody recorded is `null`.
 */
export interface PlaceOfWork {
  readonly establishmentId: Id;
  readonly municipalityCode: string | null;
  readonly subdivision: string | null;
  readonly city: string | null;
}

/** A Movement as the pack's review sees it. */
export interface MovementProposal {
  readonly proposal: 'movement';
  readonly type: MovementType;
  readonly kind: RelationshipKind;
  readonly category: string;
  readonly effectiveDate: LocalDate;
  /** The values by fact-group code, as validated. */
  readonly changes: Readonly<Record<string, unknown>>;
  /** The values in force before, by fact-group code; empty for a hire. */
  readonly before: Readonly<Record<string, unknown>>;
  /** The class of the Movement's reason (`demotion`), `null` without a reason or for an Organization's own item. */
  readonly reasonClass?: ReasonClass | null;
  /** The place of work before and after, when the Movement changes the work setting (not for a hire). */
  readonly placeOfWork?: { readonly before: PlaceOfWork | null; readonly after: PlaceOfWork | null };
}

/** An Acting Manager appointment as the pack's review sees it (substitution pay in Brazil). */
export interface ActingAppointmentProposal {
  readonly proposal: 'acting_appointment';
  readonly kind: RelationshipKind;
  readonly category: string;
  readonly from: LocalDate;
  readonly to: LocalDate | null;
}

/** What the pack's review accepts. */
export type ReviewProposal = MovementProposal | ActingAppointmentProposal;

export interface ReviewContext {
  readonly legalEntityId: Id;
  readonly country: string;
  readonly relationshipId: Id;
  readonly personId: Id;
  /** The relationship's first day (a term's start for its extensions); the effective date for a hire. */
  readonly start?: LocalDate | null;
  /** Today, for the rules that depend on whether the effective date has arrived. */
  readonly today?: LocalDate | null;
}

/** A finding of the pack's review: the copy key and its parameters, and the field it is about. */
export interface ReviewFinding {
  readonly code: string;
  readonly labelKey: string;
  readonly params?: Readonly<Record<string, string | number>>;
  readonly field?: readonly string[];
}

/** What the pack says about a proposal: never a route, only what it requires (ADR 0015 item 4). */
export interface MovementReview {
  readonly errors: readonly ReviewFinding[];
  readonly warnings: readonly ReviewFinding[];
  /** Acceptances the proposal needs (an amendment signed by the person), and whether a missing one blocks. */
  readonly acceptances: readonly { readonly code: string; readonly labelKey: string; readonly blocking: boolean }[];
  readonly documents: readonly { readonly type: string; readonly labelKey: string }[];
  readonly deadlines: readonly { readonly code: string; readonly labelKey: string; readonly due: LocalDate }[];
  /** `unsupported` when the pack checks structure only ("records only"). */
  readonly statutory: 'supported' | 'partial' | 'unsupported';
  readonly used: readonly DatasetPin[];
}

export interface ChainVerdict {
  readonly verdict: 'ok' | 'warn' | 'block';
  readonly findings: readonly ReviewFinding[];
  readonly used: readonly DatasetPin[];
}

/** A relationship in a chain, as the pack's chain rule reads it. */
export interface ChainLink {
  readonly kind: RelationshipKind;
  readonly category: string;
  readonly legalEntityId: Id;
  readonly start: LocalDate;
  readonly end: LocalDate | null;
  readonly contractType: ContractType | null;
  /** The pack's subtype of the contract (`trial`, `temporary`). */
  readonly contractSubtype?: string | null;
  /** The External Party of the contract terms (the client of a temporary worker, the school of an intern). */
  readonly externalPartyId?: Id | null;
}

export interface PeopleRelationshipPort {
  readonly categories: readonly WorkerCategory[];
  readonly contractTypes: readonly ContractTypeRule[];
  readonly numbering: NumberingPolicy;
  /** Days before a watched end the term-ending worklist and due work start; the Organization may ask for more. */
  readonly termEndingLeadDays: number;
  /**
   * The no-show window: for how many calendar days after its start date a confirmed relationship
   * whose worker never came in may still be cancelled, when no area objects
   * (`registerCancellationObjection`). Absent or 0: never after the start; it is then a
   * termination.
   */
  readonly noShowWindowDays?: number;
  /**
   * The reason classes whose increases a later Collective Adjustment may offset at the data-base
   * (`compensable_at_data_base`, read by `pay`; ADR 0170). Absent: none.
   */
  readonly compensableAtDataBase?: readonly ReasonClass[];
  reviewMovement(proposal: ReviewProposal, context: ReviewContext, date: LocalDate): MovementReview;
  validateChain(predecessor: ChainLink, successor: ChainLink, date: LocalDate): ChainVerdict;
  /** Whether a Registration Number may not be corrected any more (in Brazil, once the admission was transmitted). */
  vetoNumberCorrection(relationship: { readonly kind: RelationshipKind; readonly start: LocalDate; readonly registrationNumber: string }, date: LocalDate): { readonly veto: boolean; readonly labelKey: string | null; readonly used: readonly DatasetPin[] };
}

export const peopleRelationshipPort = definePort<PeopleRelationshipPort>({
  name: 'people.relationship',
  statutory: false,
  labelKey: 'huvela.people.relationships_core.ports.relationship',
});

// ---------------------------------------------------------------------------------------------
// Registries

function registry<T extends { readonly id: string }>(what: string) {
  const entries = new Map<string, T>();
  return {
    register(entry: T): () => void {
      const taken = entries.get(entry.id);
      if (taken && taken !== entry) throw new TypeError(`${what} ${entry.id} is registered twice`);
      entries.set(entry.id, entry);
      return () => {
        if (entries.get(entry.id) === entry) entries.delete(entry.id);
      };
    },
    get: (id: string): T | undefined => entries.get(id),
    list: (): readonly T[] => [...entries.values()],
  };
}

/** What a fact group's validation knows about the relationship. */
export interface FactGroupContext {
  readonly relationshipId: Id;
  readonly personId: Id;
  readonly legalEntityId: Id;
  /** The Legal Entity's country, for the pack that serves it. */
  readonly country: string;
  readonly kind: RelationshipKind;
  readonly traits: RelationshipTraits;
  readonly movementType: MovementType;
  readonly effectiveDate: LocalDate;
  /**
   * The Movement's reason: base pay refuses a decrease unless its class allows one. `null` when the
   * Movement has none (a hire, usually).
   */
  readonly reason: MovementReason | null;
  /**
   * The values of the groups the Movement carries that were validated before this one, in writing
   * order (contract terms, work setting, assignment...): a Cost Allocation copies the default of
   * the unit the same Movement assigns.
   */
  readonly earlier?: Readonly<Record<string, unknown>>;
}

/** An issue of a proposed value: the copy key and the field inside the group's value. */
export interface FactIssue {
  readonly field: readonly string[];
  readonly labelKey: string;
  readonly params?: Readonly<Record<string, string | number>>;
}

/**
 * A group's reading on a date: the Timeline reading (known, with its row, or `unknown` with the
 * date it is known from; a closing area may lock a period with it), or `not_applicable` when the
 * relationship's traits do not call for the group.
 */
export type FactReading<V = unknown> = TimelineReading<V> | { readonly state: 'not_applicable' };

/**
 * What a fact group wrote for one Movement: one Timeline row, or several (`pay.recurring` writes a
 * row per changed element). The Movement records every id.
 */
export type FactGroupWrite = { readonly rowId: Id } | { readonly rowIds: readonly Id[] };

/**
 * A fact group (ADR 0015 item 1). Its rows live in the owning area's own Timeline table, every row
 * with a Movement or an Import Run as its origin.
 */
export interface FactGroup<V = unknown> {
  /** The group's code: `status`, `contract_terms`, `assignment`, `base_pay`. */
  readonly id: string;
  readonly dataClass: DataClass;
  readonly labelKey: string;
  /**
   * The name of the Timeline the group writes (`people.assignment`), so a preview can say which
   * closed periods a retroactive Movement would touch. A group without one is not checked.
   */
  readonly timeline?: string;
  /** Whether the relationship's traits call for the group (base pay: on payroll); default: always. */
  calledFor?(traits: RelationshipTraits): boolean;
  /** Checks and shapes a proposed value against what is in force (`before`). */
  validate(ctx: OperationContext, input: { readonly before: V | null; readonly proposed: unknown; readonly context: FactGroupContext }): Promise<{ readonly value: V; readonly issues: readonly FactIssue[] }>;
  /**
   * Writes the value from the effective date with its origin (the Movement, or the Import Run of an
   * Opening State) and an optional reason kept on the row; returns the row or rows written.
   */
  apply(ctx: CommandContext, input: { readonly relationshipId: Id; readonly value: V; readonly effectiveDate: LocalDate; readonly origin: FactOrigin; readonly reason?: string | null }): Promise<FactGroupWrite>;
  /**
   * Writes a Correction: replaces what was recorded from `from` to the end of the row `from` falls
   * in, keeping the rows it supersedes for "as known at", with the Correction Movement as origin. A
   * group without it cannot be corrected.
   */
  correct?(ctx: CommandContext, input: { readonly relationshipId: Id; readonly value: V; readonly from: LocalDate; readonly reason: string; readonly movementId: Id }): Promise<FactGroupWrite>;
  /**
   * Cancels the Change a Movement recorded from `effectiveDate`, which has not taken effect yet. A
   * group without it cannot be part of a cancelled Movement.
   */
  cancel?(ctx: CommandContext, input: { readonly relationshipId: Id; readonly effectiveDate: LocalDate; readonly reason: string }): Promise<void>;
  /** The readings of many relationships on a date, as known now or at an instant. */
  read(ctx: OperationContext, input: { readonly relationshipIds: readonly Id[]; readonly date: LocalDate; readonly asKnownAt?: Instant }): Promise<ReadonlyMap<Id, FactReading<V>>>;
  /** Before and after for the Movement form, as copy-ready entries. */
  preview(before: V | null, after: V): readonly { readonly field: string; readonly before: unknown; readonly after: unknown }[];
  /** Optional presentation of a known value in the Person Record history. */
  historyLabel?(value: V): readonly (
    | { readonly key: string }
    | { readonly money: { readonly amount: string; readonly currency: string } }
  )[];
}

/**
 * Who writes a fact-group row: a Movement, or an Import Run writing the Opening State (ADR 0018).
 * Every row of a fact group carries exactly one.
 */
export type FactOrigin = Origin;

const factGroups = registry<FactGroup>('Fact group');
/** Registers a fact group, from the owning area's composition file. */
export const registerFactGroup = <V>(group: FactGroup<V>) => factGroups.register(group as unknown as FactGroup);
export const factGroup = (code: string) => factGroups.get(code);
export const registeredFactGroups = () => factGroups.list();

/** How much of the day an absence covers: only a whole day makes a person away. */
export const ABSENCE_COVERAGES = ['full_day', 'partial'] as const;
export type AbsenceCoverage = (typeof ABSENCE_COVERAGES)[number];

/**
 * An absence of a relationship on a date, as the absence overlay supplies it. It never says why:
 * `label` is what the overlay chose to show this viewer (time off answers the category only when
 * the viewer may see it) and `null` otherwise, so `people` never learns the type.
 */
export interface AbsenceRef {
  readonly id: Id;
  readonly from: LocalDate;
  /** The last day, or the expected one when `toIsEstimate`; `null` when nobody knows. */
  readonly to: LocalDate | null;
  readonly toIsEstimate: boolean;
  readonly coverage: AbsenceCoverage;
  readonly label: string | null;
}

/**
 * The absence overlay: who is away on a date. Registered by time off; until then nobody is away.
 * It answers for the viewer of `ctx` (the label depends on who asks), so its answer is never
 * cached across viewers.
 */
export interface AbsenceOverlay {
  readonly id: string;
  away(ctx: OperationContext, input: { readonly relationshipIds: readonly Id[]; readonly date: LocalDate }): Promise<ReadonlyMap<Id, AbsenceRef>>;
}
const overlays = registry<AbsenceOverlay>('Absence overlay');
export const registerAbsenceOverlay = (overlay: AbsenceOverlay) => overlays.register(overlay);
export const absenceOverlays = () => overlays.list();

/** The roles a Person may have, derived from related records (ADR 0014 item 1). */
export const PERSON_ROLES = ['worker', 'candidate', 'former_worker'] as const;
export type PersonRole = (typeof PERSON_ROLES)[number];

/**
 * A role another area knows about (recruiting: a candidate): the Persons of `personIds` holding it
 * on a date. This group derives `worker` and `former_worker` from relationships itself.
 */
export interface RoleContributor {
  readonly id: string;
  readonly role: Exclude<PersonRole, 'worker' | 'former_worker'>;
  holders(ctx: OperationContext, input: { readonly personIds: readonly Id[]; readonly date: LocalDate }): Promise<ReadonlySet<Id>>;
}
const roleContributors = registry<RoleContributor>('Role contributor');
export const registerRoleContributor = (contributor: RoleContributor) => roleContributors.register(contributor);
export const roleContributorList = () => roleContributors.list();

/** The relationship a confirmation check reads. */
export interface ConfirmationSubject {
  readonly relationshipId: Id;
  readonly personId: Id;
  readonly legalEntityId: Id;
  readonly kind: RelationshipKind;
  readonly start: LocalDate;
}

/**
 * A rule another group applies before a draft is confirmed, inside the confirming command: it
 * throws its own typed refusal to block the confirmation and returns otherwise.
 */
export interface ConfirmationCheck {
  readonly id: string;
  check(ctx: CommandContext, subject: ConfirmationSubject): Promise<void>;
}
const confirmationChecks = registry<ConfirmationCheck>('Confirmation check');
export const registerConfirmationCheck = (check: ConfirmationCheck) => confirmationChecks.register(check);
export const confirmationCheckList = () => confirmationChecks.list();

/** A started relationship about to be cancelled as a no-show. */
export interface NoShowSubject {
  readonly relationshipId: Id;
  readonly personId: Id;
  readonly legalEntityId: Id;
  readonly kind: RelationshipKind;
  readonly start: LocalDate;
  /** The day the cancellation is asked on. */
  readonly today: LocalDate;
}

/** Why an area refuses the cancellation, as copy; never a fact the person asking may not see. */
export interface CancellationObjection {
  /** The objecting source's id. */
  readonly source: string;
  readonly labelKey: string;
}

/**
 * What an area knows that stops a started relationship being cancelled as a no-show: it answers the
 * objections it raises, none when it has nothing recorded. Registered from the area's composition
 * file.
 */
export interface CancellationObjectionSource {
  readonly id: string;
  objections(ctx: OperationContext, subject: NoShowSubject): Promise<readonly CancellationObjection[]>;
}
const objectionSources = registry<CancellationObjectionSource>('Cancellation objection source');
export const registerCancellationObjection = (source: CancellationObjectionSource) => objectionSources.register(source);
export const cancellationObjectionSources = () => objectionSources.list();

/** What `journeys` opened, and the page under `/huvela/` the screen goes to next. */
export interface HandoverOpened {
  readonly caseId: Id;
  readonly to: string;
}

/** The termination step as the Movement form collected it. */
export interface OffboardingHandoverInput {
  readonly relationshipId: Id;
  readonly personId: Id;
  readonly legalEntityId: Id;
  /** The last day worked (inclusive), as proposed. */
  readonly lastDay: LocalDate;
  /** A code of the `people.movement_reason` Catalog offered for a termination. */
  readonly reasonCode: string;
}

/**
 * The hand-over to `journeys`, registered by `journeys` from its composition file. `openHiring`
 * opens a Hiring Case (source `manual`) for a Person the new-person page just created;
 * `openOffboarding` opens an Offboarding Case for a relationship from the termination step. Each
 * runs inside the people command that calls it and records its own audit event. A part left out
 * keeps that page as it was.
 */
export interface JourneyHandover {
  readonly id: string;
  openHiring?(ctx: CommandContext, input: { readonly personId: Id }): Promise<HandoverOpened>;
  openOffboarding?(ctx: CommandContext, input: OffboardingHandoverInput): Promise<HandoverOpened>;
}
const handovers = registry<JourneyHandover>('Journey hand-over');

/** Registers the hand-over; there is one at a time. */
export function registerJourneyHandover(handover: JourneyHandover): () => void {
  const other = handovers.list().find(entry => entry.id !== handover.id);
  if (other) throw new TypeError(`A journey hand-over is already registered (${other.id})`);
  return handovers.register(handover);
}
export const journeyHandover = (): JourneyHandover | null => handovers.list()[0] ?? null;
