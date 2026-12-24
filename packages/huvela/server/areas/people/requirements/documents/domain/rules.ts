/**
 * Document policies and requirements as data, and the pure rules over them:
 *
 * - A policy per document type: whom the Document is about (Person, relationship or Dependant), its
 *   Data Class and retention rule, whether its expiry is tracked and how early, the Acceptance level,
 *   who uploads and who reads, and the field group it evidences.
 * - A requirement: a type, predicates from a closed list (`PREDICATE_KINDS`), a trigger
 *   (`TRIGGER_KINDS`), a severity for the confirmation, and how many days the person has.
 * - `checkPredicates` / `checkTrigger`: the problems that refuse a requirement when it is saved.
 * - `appliesTo(predicates, facts)`: whether a requirement applies to a relationship; a predicate
 *   over a fact that is not known yet counts as applying and is named in `unknown`.
 * - `mergeRequirements(pack, rows)`: the pack's requirements always hold (the Organization may only
 *   mark one "held outside Huvela" with a reason), plus the Organization's own active ones.
 * - `requirementState(requirement, policy, documents, context)`: satisfied, held outside, missing,
 *   invalid (expired, or older than an "every n months" renewal), unverified (only a draft waiting
 *   for review) or expiring (inside the lead time).
 * - `renewalDue(requirement, policy, document)`: the day a new request must be opened for a
 *   Document in force.
 *
 * No free expression exists anywhere: every predicate is one of the closed kinds below.
 */
import type { DataClass } from '../../../../../kernel/access';
import type { Id } from '../../../../../kernel/ids';
import type { WorkArrangement } from '../../../../../kernel/people-port';
import { LocalDate } from '../../../../../kernel/time';
import type { RelationshipKind } from '../../../relationships/core/domain/traits';

/** Whom a Document of a type is about. */
export const DOCUMENT_SUBJECTS = ['person', 'relationship', 'dependant'] as const;
export type DocumentSubjectKind = (typeof DOCUMENT_SUBJECTS)[number];

/** Who may upload a Document of a type: the person themselves, HR, or a Guest (blocked by the Host). */
export const UPLOADERS = ['self', 'hr', 'guest'] as const;
export type Uploader = (typeof UPLOADERS)[number];

/** Who reads a Document of a type besides the holders of its Data Class. */
export const READERS = ['self', 'manager', 'hr'] as const;
export type Reader = (typeof READERS)[number];

/** How a missing document weighs on a purpose: it blocks (a confirmation is refused) or warns. */
export const SEVERITIES = ['block', 'warn'] as const;
export type Severity = (typeof SEVERITIES)[number];

/** Where a requirement comes from. */
export const REQUIREMENT_SOURCES = ['pack', 'organization'] as const;
export type RequirementSource = (typeof REQUIREMENT_SOURCES)[number];

/** A document type's policy, as the pack defaults it and the Organization saves it. */
export interface DocumentPolicy {
  /** A code of the document-type Catalog. */
  readonly type: string;
  readonly subject: DocumentSubjectKind;
  readonly dataClass: DataClass;
  /** A retention code of the Country Pack (`labour.records`). */
  readonly retentionRule: string;
  readonly tracksExpiry: boolean;
  /** Days before the expiry a renewal is asked for; `null`: the default lead time. */
  readonly expiryLeadDays: number | null;
  /** An Acceptance level the person gives on the Document, or `null` when none is asked. */
  readonly acceptanceLevel: string | null;
  readonly uploadedBy: readonly Uploader[];
  readonly readBy: readonly Reader[];
  /** The field group the Document is the evidence of (`address`, `civil_identity`), or `null`. */
  readonly evidences: string | null;
}

/** The closed list of predicate kinds. */
export const PREDICATE_KINDS = ['relationship_kind', 'worker_category', 'job', 'job_attribute', 'establishment', 'legal_entity', 'foreign_national', 'work_arrangement'] as const;
export type PredicateKind = (typeof PREDICATE_KINDS)[number];

export type Predicate
  = | { readonly kind: 'relationship_kind'; readonly values: readonly RelationshipKind[] }
    | { readonly kind: 'worker_category'; readonly values: readonly string[] }
    | { readonly kind: 'job'; readonly values: readonly Id[] }
    | { readonly kind: 'job_attribute'; readonly attribute: string; readonly values: readonly string[] }
    | { readonly kind: 'establishment'; readonly values: readonly Id[] }
    | { readonly kind: 'legal_entity'; readonly values: readonly Id[] }
    | { readonly kind: 'foreign_national' }
    | { readonly kind: 'work_arrangement'; readonly values: readonly WorkArrangement[] };

/** The closed list of triggers: when a request is opened. */
export const TRIGGER_KINDS = ['at_confirmation', 'before_start', 'every_months', 'before_expiry'] as const;
export type TriggerKind = (typeof TRIGGER_KINDS)[number];

export type Trigger
  = | { readonly kind: 'at_confirmation' }
    | { readonly kind: 'before_start'; readonly days: number }
    | { readonly kind: 'every_months'; readonly months: number }
    | { readonly kind: 'before_expiry'; readonly days: number };

/** A requirement as the pack declares it. */
export interface PackRequirement {
  /** Stable within the pack: `identity_document`. */
  readonly key: string;
  readonly type: string;
  readonly predicates: readonly Predicate[];
  readonly trigger: Trigger;
  readonly severity: Severity;
  /** Days the person has to send it once asked. */
  readonly dueDays: number;
}

/** A requirement row of the Organization: its own, or the "held outside Huvela" mark on a pack one. */
export interface OrganizationRequirement {
  readonly id: Id;
  readonly source: RequirementSource;
  /** For a mark on a pack requirement: the pack requirement's key. */
  readonly packKey: string | null;
  readonly type: string;
  readonly predicates: readonly Predicate[];
  readonly trigger: Trigger;
  readonly severity: Severity;
  readonly dueDays: number;
  /** For a type the pack marks "needs justification": why the Job needs it. */
  readonly justification: string | null;
  readonly heldOutsideReason: string | null;
  readonly active: boolean;
  readonly version: number;
}

/** A requirement in force, after merging the pack's and the Organization's. */
export interface EffectiveRequirement {
  /** `pack:<pack>:<key>` or `organization:<id>`. */
  readonly key: string;
  /** The Organization's row (its own requirement, or the mark on a pack one), when there is one. */
  readonly rowId: Id | null;
  readonly rowVersion: number | null;
  readonly source: RequirementSource;
  readonly pack: string | null;
  readonly packKey: string | null;
  readonly type: string;
  readonly predicates: readonly Predicate[];
  readonly trigger: Trigger;
  readonly severity: Severity;
  readonly dueDays: number;
  readonly justification: string | null;
  readonly heldOutside: { readonly reason: string } | null;
}

/** A refusal of a predicate or trigger, with the path of the offending value. */
export interface RuleProblem {
  readonly rule: string;
  readonly path: readonly (string | number)[];
}

const MAX_VALUES = 50;
const ATTRIBUTE = /^[a-z][a-z0-9_]{0,39}$/;

const valuesOf = (predicate: Predicate): readonly unknown[] | null => ('values' in predicate ? predicate.values : null);

/** The problems that refuse a list of predicates; empty when it may be saved. */
export function checkPredicates(predicates: readonly Predicate[]): RuleProblem[] {
  const problems: RuleProblem[] = [];
  const seen = new Set<string>();
  predicates.forEach((predicate, index) => {
    const path = ['predicates', index];
    if (!(PREDICATE_KINDS as readonly string[]).includes(predicate.kind)) {
      problems.push({ rule: 'predicate_kind', path: [...path, 'kind'] });
      return;
    }
    const key = predicate.kind === 'job_attribute' ? `${predicate.kind}:${predicate.attribute}` : predicate.kind;
    if (seen.has(key)) problems.push({ rule: 'predicate_repeated', path: [...path, 'kind'] });
    seen.add(key);
    if (predicate.kind === 'job_attribute' && !ATTRIBUTE.test(predicate.attribute)) problems.push({ rule: 'predicate_attribute', path: [...path, 'attribute'] });
    const values = valuesOf(predicate);
    if (values === null) return;
    if (values.length === 0) problems.push({ rule: 'predicate_values_required', path: [...path, 'values'] });
    if (values.length > MAX_VALUES) problems.push({ rule: 'predicate_too_many_values', path: [...path, 'values'] });
    if (values.some(value => typeof value !== 'string' || value.trim() === '')) problems.push({ rule: 'predicate_value', path: [...path, 'values'] });
  });
  return problems;
}

/** The problems that refuse a trigger; empty when it may be saved. */
export function checkTrigger(trigger: Trigger): RuleProblem[] {
  switch (trigger.kind) {
    case 'at_confirmation':
      return [];
    case 'before_start':
    case 'before_expiry':
      return Number.isInteger(trigger.days) && trigger.days >= 0 && trigger.days <= 365 ? [] : [{ rule: 'trigger_days', path: ['trigger', 'days'] }];
    case 'every_months':
      return Number.isInteger(trigger.months) && trigger.months >= 1 && trigger.months <= 120 ? [] : [{ rule: 'trigger_months', path: ['trigger', 'months'] }];
    default:
      return [{ rule: 'trigger_kind', path: ['trigger', 'kind'] }];
  }
}

/** What the predicates read about a relationship on a date; `null` when the fact is not known. */
export interface PredicateFacts {
  readonly kind: RelationshipKind;
  readonly category: string | null;
  readonly jobId: Id | null;
  /** The Job's attributes of the pack serving the relationship, by attribute code. */
  readonly jobAttributes: Readonly<Record<string, unknown>> | null;
  readonly establishmentId: Id | null;
  readonly legalEntityId: Id;
  /** The Legal Entity's country (ISO 3166-1 alpha-2). */
  readonly entityCountry: string;
  readonly nationalities: readonly string[] | null;
  readonly arrangement: WorkArrangement | null;
}

export type Verdict = 'yes' | 'no' | 'unknown';

const among = <T>(value: T | null, values: readonly T[]): Verdict => (value === null ? 'unknown' : values.includes(value) ? 'yes' : 'no');

/** Whether one predicate holds for the facts. */
export function predicateVerdict(predicate: Predicate, facts: PredicateFacts): Verdict {
  switch (predicate.kind) {
    case 'relationship_kind':
      return among(facts.kind, predicate.values);
    case 'worker_category':
      return among(facts.category, predicate.values);
    case 'job':
      return among(facts.jobId, predicate.values);
    case 'job_attribute': {
      if (facts.jobAttributes === null) return 'unknown';
      const value = facts.jobAttributes[predicate.attribute];
      if (value === undefined || value === null) return 'no';
      const text = typeof value === 'string' ? value : JSON.stringify(value);
      return predicate.values.includes(text) ? 'yes' : 'no';
    }
    case 'establishment':
      return among(facts.establishmentId, predicate.values);
    case 'legal_entity':
      return among(facts.legalEntityId, predicate.values);
    case 'foreign_national':
      if (facts.nationalities === null || facts.nationalities.length === 0) return 'unknown';
      return facts.nationalities.includes(facts.entityCountry.toUpperCase()) ? 'no' : 'yes';
    case 'work_arrangement':
      return among(facts.arrangement, predicate.values);
  }
}

/**
 * Whether a requirement applies: every predicate holds or cannot be told yet. A predicate that
 * cannot be told counts as applying (asking is the safe side) and is listed in `unknown`.
 */
export function appliesTo(predicates: readonly Predicate[], facts: PredicateFacts): { readonly applies: boolean; readonly unknown: readonly PredicateKind[] } {
  const unknown: PredicateKind[] = [];
  for (const predicate of predicates) {
    const verdict = predicateVerdict(predicate, facts);
    if (verdict === 'no') return { applies: false, unknown: [] };
    if (verdict === 'unknown') unknown.push(predicate.kind);
  }
  return { applies: true, unknown };
}

/** Whether a requirement names the relationship's Job explicitly (what a "needs justification" type requires). */
export const namesJob = (predicates: readonly Predicate[], jobId: Id | null): boolean =>
  jobId !== null && predicates.some(predicate => predicate.kind === 'job' && predicate.values.includes(jobId));

/**
 * The requirements in force: every pack requirement (the Organization cannot drop one; a mark with a
 * reason makes it "held outside Huvela"), then the Organization's own active requirements. A mark on
 * a key the pack no longer declares is ignored.
 */
export function mergeRequirements(pack: { readonly code: string; readonly requirements: readonly PackRequirement[] }, rows: readonly OrganizationRequirement[]): EffectiveRequirement[] {
  const marks = new Map(rows.filter(row => row.source === 'pack' && row.packKey !== null).map(row => [row.packKey!, row]));
  const fromPack = pack.requirements.map((requirement): EffectiveRequirement => {
    const mark = marks.get(requirement.key);
    const reason = mark?.heldOutsideReason?.trim() || null;
    return {
      key: `pack:${pack.code}:${requirement.key}`,
      rowId: mark?.id ?? null,
      rowVersion: mark?.version ?? null,
      source: 'pack',
      pack: pack.code,
      packKey: requirement.key,
      type: requirement.type,
      predicates: requirement.predicates,
      trigger: requirement.trigger,
      severity: requirement.severity,
      dueDays: requirement.dueDays,
      justification: null,
      heldOutside: reason ? { reason } : null,
    };
  });
  const own = rows.filter(row => row.source === 'organization' && row.active).map((row): EffectiveRequirement => ({
    key: `organization:${row.id}`,
    rowId: row.id,
    rowVersion: row.version,
    source: 'organization',
    pack: null,
    packKey: null,
    type: row.type,
    predicates: row.predicates,
    trigger: row.trigger,
    severity: row.severity,
    dueDays: row.dueDays,
    justification: row.justification,
    heldOutside: null,
  }));
  return [...fromPack, ...own];
}

/** The state of a requirement for one relationship. */
export const REQUIREMENT_STATES = ['satisfied', 'held_outside', 'missing', 'invalid', 'unverified', 'expiring'] as const;
export type RequirementState = (typeof REQUIREMENT_STATES)[number];

/** A Document as the evaluation sees it: never its content. */
export interface DocumentFact {
  readonly id: Id;
  readonly type: string;
  readonly relationshipId: Id | null;
  /** Whether an issued version is in force. */
  readonly issued: boolean;
  /** The day the version in force was issued. */
  readonly issuedOn: LocalDate | null;
  /** Whether a version waits for review. */
  readonly pendingReview: boolean;
  readonly expiresOn: LocalDate | null;
}

/** The default lead time before an expiry or a renewal, in days. */
export const DEFAULT_LEAD_DAYS = 30;

/** Days before the expiry or renewal date the requirement counts as expiring. */
export function leadDaysOf(requirement: Pick<EffectiveRequirement, 'trigger'>, policy: Pick<DocumentPolicy, 'expiryLeadDays'>): number {
  if (requirement.trigger.kind === 'before_expiry') return requirement.trigger.days;
  return policy.expiryLeadDays ?? DEFAULT_LEAD_DAYS;
}

/** The day a Document in force must be renewed: its expiry when tracked, or n months after it was issued for an "every n months" requirement. */
export function renewalDate(requirement: Pick<EffectiveRequirement, 'trigger'>, policy: Pick<DocumentPolicy, 'tracksExpiry'>, document: Pick<DocumentFact, 'issuedOn' | 'expiresOn'>): LocalDate | null {
  const dates: LocalDate[] = [];
  if (policy.tracksExpiry && document.expiresOn) dates.push(document.expiresOn);
  if (requirement.trigger.kind === 'every_months' && document.issuedOn) dates.push(LocalDate.addMonths(document.issuedOn, requirement.trigger.months));
  return dates.sort(LocalDate.compare)[0] ?? null;
}

/** The day a renewal request is opened: the lead time before the renewal date. */
export function renewalDue(requirement: Pick<EffectiveRequirement, 'trigger'>, policy: Pick<DocumentPolicy, 'tracksExpiry' | 'expiryLeadDays'>, document: Pick<DocumentFact, 'issuedOn' | 'expiresOn'>): LocalDate | null {
  const renewal = renewalDate(requirement, policy, document);
  return renewal === null ? null : LocalDate.addDays(renewal, -leadDaysOf(requirement, policy));
}

/**
 * The state of a requirement for a relationship on a date, from the Person's Documents of its type
 * (only those of this relationship when the policy's subject is the relationship): the newest
 * issued Document decides; with none, a draft waiting for review is `unverified`; with nothing at
 * all, `missing`.
 */
export function requirementState(
  requirement: EffectiveRequirement,
  policy: Pick<DocumentPolicy, 'subject' | 'tracksExpiry' | 'expiryLeadDays'>,
  documents: readonly DocumentFact[],
  context: { readonly relationshipId: Id; readonly today: LocalDate },
): { readonly state: RequirementState; readonly documentId: Id | null; readonly renewOn: LocalDate | null } {
  if (requirement.heldOutside) return { state: 'held_outside', documentId: null, renewOn: null };
  const candidates = documents.filter(document => document.type === requirement.type
    && (policy.subject !== 'relationship' || document.relationshipId === context.relationshipId));
  const issued = candidates.filter(document => document.issued)
    .sort((a, b) => (b.issuedOn ?? '').localeCompare(a.issuedOn ?? ''))[0];
  if (issued) {
    const renewal = renewalDate(requirement, policy, issued);
    if (renewal === null) return { state: 'satisfied', documentId: issued.id, renewOn: null };
    if (LocalDate.compare(renewal, context.today) < 0) return { state: 'invalid', documentId: issued.id, renewOn: renewal };
    const lead = leadDaysOf(requirement, policy);
    const state = LocalDate.compare(renewal, LocalDate.addDays(context.today, lead)) <= 0 ? 'expiring' : 'satisfied';
    return { state, documentId: issued.id, renewOn: renewal };
  }
  const pending = candidates.find(document => document.pendingReview);
  if (pending) return { state: 'unverified', documentId: pending.id, renewOn: null };
  return { state: 'missing', documentId: null, renewOn: null };
}

/** Whether a state asks for something to be done (a request, a review, a renewal). */
export const isOpenState = (state: RequirementState): boolean => state !== 'satisfied' && state !== 'held_outside';
