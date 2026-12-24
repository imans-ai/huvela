/**
 * The effective-access rule of ADR 0008 and ADR 0014 item 7, as pure functions.
 *
 * Effective access = the Host Permission (the capability) ∧ one rule that by itself covers the
 * capability, the subject and the Data Classes: the self rule, the reporting-line rule or one Grant.
 * Capabilities, populations and classes are never combined across rules.
 *
 * What is decided here: which rules can apply to a request (`candidateRules`), which one a row is
 * read under and which of its fields survive (`chooseRule`), whether a write is allowed
 * (`decideWrite`), and the fixed tables behind them (self and manager classes, Person-level
 * classes, what break-glass never reaches, the Permission of each sensitive class). Whether a rule
 * covers a subject (its population) is decided in SQL by the caller, from the predicate builders
 * of the people port.
 */
import type { Id } from '../../ids';
import type { Instant } from '../../time';
import type { DataClass } from '../index';
import type { GrantConstraints } from './constraints';

/** Reading or changing data. */
export type AccessAction = 'read' | 'write';

/** What a read returns the data for: shown, downloaded as a file or exported in bulk. */
export type ReadPurpose = 'read' | 'download' | 'export';

/** How far a derived rule (self, reporting line) reaches for a capability. */
export type DerivedReach = 'none' | 'read' | 'write';

/**
 * The classes an area may release on the self rule and on the reporting-line rule for a capability
 * it owns (ADR 0174): the person reads their released review result, the manager a Result Summary
 * or a report's development notes. A list in code, not a setting; `talent` is never on it.
 */
export const RELEASABLE_CLASSES = ['performance', 'development'] as const satisfies readonly DataClass[];
export type ReleasableClass = (typeof RELEASABLE_CLASSES)[number];

/** The classes a capability releases on each derived rule, beyond `SELF_CLASSES` and `MANAGER_CLASSES`. */
export interface ReleasedClasses {
  readonly self?: readonly ReleasableClass[];
  readonly manager?: readonly ReleasableClass[];
}

/**
 * How the derived rules apply to one capability. An unregistered capability is read under both
 * derived rules and written under neither: a write about oneself or one's reports exists only where
 * the owning area registers it.
 */
export interface CapabilityRules {
  readonly self: DerivedReach;
  readonly manager: DerivedReach;
  /** The releasable classes the owning area lets through on each derived rule; none when absent. */
  readonly release?: ReleasedClasses;
}

/**
 * The classes no rule but the self rule reads about the actor's own Person (ADR 0104 item 2): an HR
 * Grant over everyone does not open the holder's own in-flight review, potential or planned raise.
 * The self rule reaches `performance` only where an area released it, and never `talent` or
 * `compensation_planning`.
 */
export const NO_SELF_READ_CLASSES: readonly DataClass[] = ['performance', 'talent', 'compensation_planning'];

export const DEFAULT_CAPABILITY_RULES: CapabilityRules = Object.freeze({ self: 'read', manager: 'read' });

/** Capabilities that work only through a Grant whose Access Profile names them. */
export const GRANT_ONLY_CAPABILITIES = [
  'huvela.people.merge',
  'huvela.registration_number.correct',
  'huvela.import.commit',
  'huvela.visibility.restrict',
  'huvela.classification_review.manage',
  'huvela.people.retained_read',
  'huvela.people.configure',
  // The class codes no derived rule reaches: planning rows have no self rule and no manager default
  // (ADR 0061); talent is read and written only through a Grant (ADR 0104, ADR 0123).
  'huvela.compensation_planning.read',
  'huvela.talent.read',
  'huvela.talent.manage',
  // Every specialist and planner capability of compensation (ADR 0061): a Permission alone exposes
  // nobody's pay, ranges or planning.
  'huvela.pay_reviews.plan',
  'huvela.variable_pay.nominate',
  'huvela.compensation.view',
  'huvela.pay_structures.manage',
  'huvela.pay_reviews.manage',
  'huvela.variable_pay.manage',
  'huvela.benefit_choices.manage',
  'huvela.pay_equity.view',
  'huvela.people_cost.view',
  'huvela.pay_structures.publish',
  'huvela.pay_reviews.launch',
  'huvela.pay_reviews.release',
  'huvela.compensation.export',
  'huvela.variable_pay.classify',
  'huvela.variable_pay.deliver',
  'huvela.pay_equity.run',
  'huvela.pay_equity.outliers',
  'huvela.people_budget.manage',
  'huvela.compensation.configure',
  // Goals: reopening a sealed Goal Result and reading confidential goals work
  // only through a Grant naming them.
  'huvela.goals.reopen',
  'huvela.goals.confidential',
] as const;

/**
 * What a linked Person reads about themself. `performance` and `disciplinary` come as the owning
 * area releases them, and nobody's `whistleblowing_identity` ever. `health_clinical` is read about
 * oneself (ADR 0152: "the person reads everything of their own that Huvela holds"):
 * one's own medical certificate and accident attestation; a manager never reads it.
 * `payroll_restricted` is read about oneself: one's own court orders, loans and advances; a Payee's
 * payment account is a third party's data, and the pay area leaves it out of what it returns to the
 * subject. Of the other classes, `compensation_planning` and `talent` never reach
 * their subject, `performance` and `development` come only as the owning area releases them for a
 * capability (`RELEASABLE_CLASSES`), and `candidate_pay`, `internal_content` and
 * `intranet_activity` do not reach the self rule.
 */
export const SELF_CLASSES: readonly DataClass[] = [
  'directory', 'employment', 'personal_identity', 'compensation', 'payroll_financial', 'time', 'health_occupational', 'health_clinical',
  'protected', 'payroll_restricted',
];

/**
 * The classes the self rule carries on a self-only record (`selfOnly`) without their class
 * Permission. A class Permission gates reading and changing that class about other people; a
 * self-only record has no other reader, so the Permission would only lock its subject out. Session
 * 02 ("Permissions and Access Profiles") gives every employee their own Voluntary
 * Self-identification, written only by them, while `huvela.protected.*` go to specialists. Only
 * `protected` is available to all self-only operations. The benefit-specific self-service
 * capabilities below release only their own class, and only on the self rule.
 */
export const SELF_ONLY_CLASSES: readonly DataClass[] = ['protected'];

const SELF_SERVICE_CLASSES: Readonly<Record<string, readonly DataClass[]>> = {
  'huvela.benefit_choices.elect': ['compensation'],
  'huvela.benefits.self': ['payroll_financial'],
};

/**
 * What a manager reads about current reports (ADR 0008): directory data, employment basics,
 * schedules, time exceptions and absence dates. Never clinical health, bank data or protected
 * characteristics; pay only by Grant.
 */
export const MANAGER_CLASSES: readonly DataClass[] = ['directory', 'employment', 'time'];

/** Classes about the Person, not one relationship (ADR 0014 item 7); every other class is relationship-level. */
export const PERSON_LEVEL_CLASSES: readonly DataClass[] = ['personal_identity', 'directory', 'protected'];

/** What a break-glass Grant can never reach (ADR 0008; `talent`: ADR 0104). */
export const BREAK_GLASS_EXCLUDED: readonly DataClass[] = ['health_clinical', 'whistleblowing_identity', 'talent'];

/**
 * Capabilities a break-glass Grant never carries, whatever its profile holds (ADR 0161): the
 * diversity page's code and every aggregate code of `insights`; and the two class codes of `talent`
 * (ADR 0104), so that a break-glass Grant holds neither the class nor a code that names it. A
 * break-glass Grant carries no Aggregate Entitlement either (`entitlementGrants`).
 */
export const BREAK_GLASS_EXCLUDED_CAPABILITIES: readonly string[] = ['huvela.insights.diversity_view', 'huvela.talent.read', 'huvela.talent.manage'];

/** The prefix of the aggregate codes `insights` declares (`huvela.insights.aggregate_guarded`). */
const AGGREGATE_CODE_PREFIX = 'huvela.insights.aggregate_';

/** Whether a break-glass Grant can never carry this capability. */
export function breakGlassExcludes(capability: string): boolean {
  return BREAK_GLASS_EXCLUDED_CAPABILITIES.includes(capability) || capability.startsWith(AGGREGATE_CODE_PREFIX);
}

/** Whether a Grant carries a capability, row-level: a break-glass Grant never carries the codes above. */
export function grantCarries(grant: Pick<GrantFacts, 'kind' | 'capabilities'>, capability: string): boolean {
  return grant.capabilities.includes(capability) && !(grant.kind === 'break_glass' && breakGlassExcludes(capability));
}

/**
 * The Access Profiles whose holders are clinicians (ADR 0152): a Grant of any other profile that
 * returns `health_clinical` is an open by a non-clinical holder, counted for the privacy officer.
 */
export const CLINICAL_PROFILES: readonly string[] = ['health_professional'];

/** Classes the default administrator profile never carries. */
export const ADMINISTRATOR_EXCLUDED: readonly DataClass[] = ['health_clinical', 'whistleblowing_identity'];

/**
 * The Host Permission of each sensitive class, by action (ADR 0008). `protected` has a code for
 * reading and one for changing, declared by the people area; `payroll_restricted` and `talent` have
 * the two as well, declared by this module with the single codes of the other sensitive classes.
 * The non-sensitive classes have none.
 */
export const CLASS_PERMISSIONS: Readonly<Partial<Record<DataClass, { readonly read: string; readonly write: string }>>> = {
  compensation: { read: 'huvela.compensation.read', write: 'huvela.compensation.read' },
  payroll_financial: { read: 'huvela.payroll_financial.read', write: 'huvela.payroll_financial.read' },
  disciplinary: { read: 'huvela.disciplinary.read', write: 'huvela.disciplinary.read' },
  health_occupational: { read: 'huvela.health_occupational.read', write: 'huvela.health_occupational.read' },
  health_clinical: { read: 'huvela.health_clinical.read', write: 'huvela.health_clinical.read' },
  protected: { read: 'huvela.protected.read', write: 'huvela.protected.manage' },
  whistleblowing_identity: { read: 'huvela.whistleblowing_identity.read', write: 'huvela.whistleblowing_identity.read' },
  payroll_restricted: { read: 'huvela.payroll_restricted.read', write: 'huvela.payroll_restricted.manage' },
  compensation_planning: { read: 'huvela.compensation_planning.read', write: 'huvela.compensation_planning.read' },
  candidate_pay: { read: 'huvela.candidate_pay.read', write: 'huvela.candidate_pay.read' },
  talent: { read: 'huvela.talent.read', write: 'huvela.talent.manage' },
};

/** The rules of the access log: a Grant, or one of the derived rules. */
export const SELF_RULE = 'access.self';
export const REPORTING_LINE_RULE = 'access.reporting_line';

/**
 * What allowed a read or a write: a Grant, the self or reporting-line rule, or an Involvement Rule
 * by its id (`recruiting.hiring_team`).
 */
export type AllowedBy = { readonly grantId: Id } | { readonly rule: string };

/** The kinds of rule a returned row names as what allowed it. */
export const ROW_RULES = ['self', 'reporting_line', 'involvement', 'grant', 'break_glass'] as const;
export type RowRule = (typeof ROW_RULES)[number];

/**
 * What allowed one row a read returned: the self or reporting-line rule, an Involvement Rule (`id`
 * its rule id), a Grant (`id` the Grant's), or a break-glass Grant (`id` the Grant's), so that an
 * area can narrow what it shows by the path (performance limits a break-glass read to Result
 * Summaries).
 */
export interface RowAllowedBy {
  readonly rule: RowRule;
  readonly id?: string;
}

/** The rule a row read under `rule` reports; `breakGlass` says which Grants are break-glass. */
export function rowAllowedBy(rule: CandidateRule, breakGlass: (grantId: Id) => boolean): RowAllowedBy {
  const population = rule.population;
  if (population.kind === 'self') return { rule: 'self' };
  if (population.kind === 'reporting_line') return { rule: 'reporting_line' };
  if (population.kind === 'involvement') return { rule: 'involvement', id: population.rule };
  const grantId = 'grantId' in rule.allowedBy ? rule.allowedBy.grantId : null;
  if (grantId === null) throw new TypeError(`Access rule ${rule.key} has a Grant's population and no Grant`);
  return { rule: breakGlass(grantId) ? 'break_glass' : 'grant', id: grantId };
}

/** A Grant as the rule needs it: what its profile version carries and when it is in force. */
export interface GrantFacts {
  readonly id: Id;
  readonly kind: 'standard' | 'temporary' | 'break_glass';
  readonly capabilities: readonly string[];
  readonly dataClasses: readonly DataClass[];
  /**
   * The Aggregate Entitlements its profile version carries (ADR 0161): capabilities that open a
   * Metric as aggregates over the Grant's population and never a row. Absent: none.
   */
  readonly aggregateEntitlements?: readonly string[];
  /** null: every Legal Entity. */
  readonly legalEntityIds: readonly Id[] | null;
  /** null: every unit. */
  readonly unitIds: readonly Id[] | null;
  readonly startsAt: Instant;
  readonly endsAt: Instant | null;
  readonly endedAt: Instant | null;
  /** The Designated Reviewer constraints the Grant carries; none when absent. */
  readonly constraints?: GrantConstraints | null;
  /** Whether its profile is a clinician's (`CLINICAL_PROFILES`). */
  readonly clinical?: boolean;
  /** An area Grant's population kind and its reference; none: Legal Entities and units only. */
  readonly populationKind?: AreaPopulation | null;
  /** The one record an area Grant is bound to; none when absent. */
  readonly resource?: GrantResource | null;
}

/** A population kind an area registered, with what names its members. */
export interface AreaPopulation {
  readonly code: string;
  readonly ref: Readonly<Record<string, string>>;
}

/** The record of the issuing area a Grant is bound to: a read that names a record of this kind reaches this one only. */
export interface GrantResource {
  readonly kind: string;
  readonly id: Id;
}

/** Whether a Grant gives anything only after its holder's Acceptance. */
export const needsAcceptance = (grant: Pick<GrantFacts, 'constraints'>): boolean => Boolean(grant.constraints?.requiresAcceptance);

/** The population a rule covers, for the caller to turn into SQL. */
export type RulePopulation
  = | { readonly kind: 'self' }
    | { readonly kind: 'reporting_line' }
    | {
      readonly kind: 'grant';
      readonly legalEntityIds: readonly Id[] | null;
      readonly unitIds: readonly Id[] | null;
      /** Leave out the actor's Person and their reporting line (a Designated Reviewer). */
      readonly excludeOwnLine: boolean;
      /** An area Grant's population kind, besides its Legal Entities. */
      readonly populationKind?: AreaPopulation;
      /** The record an area Grant is bound to. */
      readonly resource?: GrantResource;
    }
    | {
      readonly kind: 'involvement';
      /** The Involvement Rule's id. */
      readonly rule: string;
      /** The role whose memberships this candidate covers. */
      readonly role: string;
    };

/** An Involvement Rule as the pure rule needs it: its id and the classes of each role. */
export interface InvolvementFacts {
  readonly id: string;
  readonly roles: Readonly<Record<string, readonly DataClass[]>>;
}

/** One rule that may allow a request, with the classes it lets through. */
export interface CandidateRule {
  /** Stable within a request: `self`, `manager`, `grant:<id>` or `involvement:<rule>:<role>`. */
  readonly key: string;
  readonly allowedBy: AllowedBy;
  readonly population: RulePopulation;
  /** The classes it allows, already narrowed to the sensitive classes whose Permission the actor holds. */
  readonly classes: readonly DataClass[];
}

/** Whether a Grant gives anything at `now`: started, not past its planned end, not ended early. */
export function grantInForce(grant: Pick<GrantFacts, 'startsAt' | 'endsAt' | 'endedAt'>, now: Instant): boolean {
  return grant.startsAt <= now && (grant.endsAt === null || now < grant.endsAt) && (grant.endedAt === null || now < grant.endedAt);
}

/** A Grant's population as a rule's: its Legal Entities and units, and an area Grant's population kind and resource. */
export function grantPopulation(grant: GrantFacts): RulePopulation {
  return {
    kind: 'grant',
    legalEntityIds: grant.legalEntityIds,
    unitIds: grant.unitIds,
    excludeOwnLine: grant.constraints?.excludeOwnLine === true,
    ...(grant.populationKind ? { populationKind: grant.populationKind } : {}),
    ...(grant.resource ? { resource: grant.resource } : {}),
  };
}

/** Whether a class needs its own Permission, and which one for this action. */
export function classPermission(dataClass: DataClass, action: AccessAction): string | null {
  return CLASS_PERMISSIONS[dataClass]?.[action] ?? null;
}

const reaches = (reach: DerivedReach, action: AccessAction) => reach === 'write' || (reach === 'read' && action === 'read');

export interface CandidateRequest {
  readonly capability: string;
  readonly action: AccessAction;
  readonly purpose: ReadPurpose;
  /** The record is readable only by its subject (Voluntary Self-identification). */
  readonly selfOnly: boolean;
  /** The Host Permission check. */
  readonly can: (code: string) => boolean;
  readonly rules: CapabilityRules;
  /** Whether the actor is linked to a Person. */
  readonly linked: boolean;
  /** Whether the actor's Person has relationships in force today (the reporting line starts from them). */
  readonly hasRelationships: boolean;
  readonly grants: readonly GrantFacts[];
  /** The Grants needing an Acceptance whose holder gave it; any other such Grant gives nothing. */
  readonly acceptedGrantIds?: readonly Id[];
  /** The Involvement Rules registered for this capability and the read's subject kind; none when absent. */
  readonly involvement?: readonly InvolvementFacts[];
  readonly now: Instant;
}

const isGrantOnly = (capability: string) => (GRANT_ONLY_CAPABILITIES as readonly string[]).includes(capability);

/**
 * The rules that may allow a request, in the order they are preferred, narrowest first: self,
 * reporting line, Involvement Rules by id and role, standard and temporary Grants by id, then
 * break-glass Grants by id. None without the capability. A self-only record has only the self rule;
 * an export only Grants ("an export must be covered, for every class requested, by one Grant"). A
 * Grant whose Acceptance is missing is no candidate at all. An Involvement Rule is a derived rule:
 * it reads only (no write is authorised by it), for a linked actor, one candidate per role, each
 * with that role's classes.
 */
export function candidateRules(request: CandidateRequest): CandidateRule[] {
  if (!request.can(request.capability)) return [];
  const permitted = (classes: readonly DataClass[]) => classes.filter((item) => {
    const code = classPermission(item, request.action);
    return code === null || request.can(code);
  });
  const rules = isGrantOnly(request.capability) ? { self: 'none' as const, manager: 'none' as const } : request.rules;
  const found: CandidateRule[] = [];
  const derived = request.purpose !== 'export';
  if (derived && request.linked && reaches(rules.self, request.action)) {
    const classes = permitted([...SELF_CLASSES, ...(rules.release?.self ?? [])]);
    const own = request.selfOnly
      ? [...SELF_ONLY_CLASSES, ...(SELF_SERVICE_CLASSES[request.capability] ?? [])].filter(item => !classes.includes(item))
      : [];
    found.push({ key: 'self', allowedBy: { rule: SELF_RULE }, population: { kind: 'self' }, classes: [...classes, ...own] });
  }
  if (request.selfOnly) return found;
  if (derived && request.hasRelationships && reaches(rules.manager, request.action)) {
    const classes = permitted([...MANAGER_CLASSES, ...(rules.release?.manager ?? [])]);
    found.push({ key: 'manager', allowedBy: { rule: REPORTING_LINE_RULE }, population: { kind: 'reporting_line' }, classes });
  }
  if (derived && request.linked && request.action === 'read' && !isGrantOnly(request.capability)) {
    const involvement = [...(request.involvement ?? [])].sort((a, b) => a.id.localeCompare(b.id));
    for (const rule of involvement) {
      for (const role of Object.keys(rule.roles).sort()) {
        found.push({
          key: `involvement:${rule.id}:${role}`,
          allowedBy: { rule: rule.id },
          population: { kind: 'involvement', rule: rule.id, role },
          classes: permitted(rule.roles[role] ?? []),
        });
      }
    }
  }
  const grants = request.grants
    .filter(grant => grantInForce(grant, request.now) && grantCarries(grant, request.capability))
    .filter(grant => !needsAcceptance(grant) || (request.acceptedGrantIds ?? []).includes(grant.id))
    .sort((a, b) => (Number(a.kind === 'break_glass') - Number(b.kind === 'break_glass')) || a.id.localeCompare(b.id));
  for (const grant of grants) {
    const reachable = grant.kind === 'break_glass' ? grant.dataClasses.filter(item => !BREAK_GLASS_EXCLUDED.includes(item)) : grant.dataClasses;
    found.push({
      key: `grant:${grant.id}`,
      allowedBy: { grantId: grant.id },
      population: grantPopulation(grant),
      classes: permitted(reachable),
    });
  }
  return found;
}

/** A field of a row and the classes it holds (none: not personal data, always kept). */
export interface FieldClasses {
  readonly name: string;
  readonly classes: readonly DataClass[];
}

export interface RowDecision {
  readonly rule: CandidateRule;
  /** The fields the rule lets through. */
  readonly kept: readonly string[];
  readonly hidden: readonly string[];
}

const covers = (rule: CandidateRule, classes: readonly DataClass[]) => classes.every(item => rule.classes.includes(item));

/**
 * A rule as it reads a row about the actor's own Person: every rule but the self rule loses
 * `NO_SELF_READ_CLASSES` (a Grant or an Involvement Rule never reads one's own review, potential or
 * planned raise; ADR 0104 item 2, "a person reads their own review only through the self rule").
 */
export function aboutActor(rule: CandidateRule): CandidateRule {
  if (rule.population.kind === 'self' || !rule.classes.some(item => NO_SELF_READ_CLASSES.includes(item))) return rule;
  return { ...rule, classes: rule.classes.filter(item => !NO_SELF_READ_CLASSES.includes(item)) };
}

/**
 * Which one of the rules covering a row it is read under, and which fields survive: the rule that
 * keeps the most fields, the earliest (the narrowest, in the order of `candidateRules`) on a tie. A
 * field is kept only when that one rule carries every class of the field, so two rules never add up
 * to more than either gives. The row reports that rule as what allowed it (`rowAllowedBy`): a
 * break-glass Grant is reported only when no other rule gives as much.
 */
export function chooseRule(covering: readonly CandidateRule[], fields: readonly FieldClasses[]): RowDecision | null {
  let best: RowDecision | null = null;
  for (const rule of covering) {
    const kept = fields.filter(field => covers(rule, field.classes)).map(field => field.name);
    if (!best || kept.length > best.kept.length) {
      best = { rule, kept, hidden: fields.filter(field => !kept.includes(field.name)).map(field => field.name) };
    }
  }
  return best;
}

/** Why a write was refused; each is the code of a typed `no_access`. */
export type WriteRefusal = 'no_self_write' | 'outside_population' | 'classes_not_covered';

/**
 * Whether a write is allowed, given the rules whose population covers its subject: the first that
 * carries every class the write touches. A write about the actor's own Person or relationship is
 * allowed only under the self rule (the area registered the capability for self writes); a Grant,
 * break-glass included, never authorises it.
 */
export function decideWrite(input: { covering: readonly CandidateRule[]; classes: readonly DataClass[]; aboutSelf: boolean }): { allowedBy: AllowedBy } | { refused: WriteRefusal } {
  const usable = input.aboutSelf ? input.covering.filter(rule => rule.population.kind === 'self') : input.covering;
  const allowed = usable.find(rule => covers(rule, input.classes));
  if (allowed) return { allowedBy: allowed.allowedBy };
  if (input.aboutSelf && input.covering.some(rule => rule.population.kind !== 'self')) return { refused: 'no_self_write' };
  return { refused: input.covering.length === 0 ? 'outside_population' : 'classes_not_covered' };
}
