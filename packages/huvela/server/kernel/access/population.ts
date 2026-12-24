/**
 * Enforcement (ADR 0008): how an area's entry point reads and changes personal data.
 *
 * - `readWithAccess(ctx, request)`: the area writes its query once, putting the population
 *   predicate in its `where` and the access columns in its `select`; the module runs it, removes
 *   from every row the fields whose classes the one rule that row is read under does not carry, and
 *   writes the access log. There is no way to get the rows without the projection.
 * - `population(ctx, request)`: the predicate alone, for a count or an existence check, which
 *   returns no field.
 * - `authorize(ctx, request)`: before a write about one subject; throws a typed `no_access` naming
 *   the rule that refused it.
 *
 * Before any rule, the actor's Actor Stage (ADR 0081): a linked pre-hire or former worker is
 * refused a capability its owner did not open for that stage, with `no_access` and the rule
 * `access.stage` (the screen shows it as its "no access" state); `population` answers `false`.
 *
 * Populations are SQL built from the people port's two predicate builders (reporting line, units
 * with descendants, both as of today) and the Legal Entity column of the subject; this module reads
 * no people or organisation table.
 *
 * Designated Reviewer Grants: a Grant that `excludeOwnLine` leaves the actor's Person and reporting
 * line out of its population; a Grant that needs an Acceptance is no rule at all until the actor's
 * Person accepted its policy; a read returning `health_clinical` under the Grant of a non-clinical
 * holder is counted for the privacy officer (`clinical.ts`).
 *
 * Involvement Rules (ADR 0174; `involvement.ts`): a read that names its subject kind and a `record`
 * column is also reached through the actor's memberships in the rules registered for that kind and
 * capability, one candidate per role; a row read under one carries `accessInvolvement`. Every
 * returned row carries `allowedBy`, not enumerable: the rule or Grant it was read under, a
 * break-glass Grant named `break_glass`. No self read through a Grant: on a row about the actor's
 * own Person, every rule but the self rule loses `performance`, `talent` and
 * `compensation_planning` (`NO_SELF_READ_CLASSES`).
 *
 * Area Grants (ADR 0061; `population-kinds.ts`): a Grant over a population kind an area registered
 * reaches, within its Legal Entities, the members the area's SQL names; a Grant bound to a record
 * of the area reaches, on a read that names a record of that kind (`subject.resource`), only that
 * record's rows. The self-exclusion holds for it as for every Grant: it never reads the holder's
 * own `compensation_planning`, and never writes about the holder.
 *
 * Reach sources (ADR 0071): when the subject names its source (`via`), every
 * rule's population also requires the row's source to be one the capability travels through
 * (`capabilityTravelsVia`, `people.person` only unless its owner named others); when it names its
 * own unit (`unit`), a Grant over units also reaches the row through that unit and every unit
 * under it today, besides the relationship's placement.
 */
import { type SQL, getTableColumns, inArray, or, sql } from 'drizzle-orm';
import { type AnyPgColumn, pgTable, text, uuid } from 'drizzle-orm/pg-core';
import type { PermissionCode } from '@imans/app-kit';
import { type AnyTenantTable, type DataClass, dataClassesOf } from '../../db/schema/columns';
import { type QueryDescriptor, writeAccessLog } from '../audit';
import type { OperationContext } from '../http';
import type { Id, SubjectKind } from '../ids';
import { people } from '../people-port';
import { acceptedGrantIds } from './acceptance';
import { capabilityRules, capabilityStages, capabilityTravelsVia } from './capabilities';
import { recordClinicalOpen } from './clinical';
import { type AccessContext, accessContext } from './context';
import {
  type AccessAction, type AllowedBy, type AreaPopulation, type CandidateRule, type FieldClasses, type ReadPurpose, type RowAllowedBy, aboutActor as asAboutActor, candidateRules,
  chooseRule, decideWrite, rowAllowedBy,
} from './domain/rules';
import { stageAllows } from './domain/stage';
import { noAccess, noPermission, refuse } from './errors';
import { involvementRulesFor, membersOf } from './involvement';
import { populationKindOf } from './population-kinds';
import { unitsUnder } from './units';

/**
 * The columns that say whom a row is about. `person` is required; `relationship` and `legalEntity`
 * are required for the reporting-line rule, unit and Legal Entity populations to reach the row. A
 * Person-level read joins the Person to its relationships and names both: the row of a relationship
 * outside the population is filtered out, and nothing about it is revealed.
 */
export interface SubjectColumns {
  readonly person: AnyPgColumn;
  readonly relationship?: AnyPgColumn | null;
  readonly legalEntity?: AnyPgColumn | null;
  /**
   * The id of the record of the read's subject kind (a Candidacy, a Goal), for an Involvement Rule
   * registered for that kind to reach the row through the actor's memberships; none: no
   * Involvement Rule reaches it.
   */
  readonly record?: AnyPgColumn | null;
  /**
   * The row's own unit (a Candidacy's Opening's unit), reached by a Grant over that unit or one
   * above it, besides the relationship's placement; none: only the placement.
   */
  readonly unit?: AnyPgColumn | null;
  /**
   * The row's reach source (`people.person`, `recruiting.candidacy`): the row is reached only under
   * a capability that travels through it; none: the read is not filtered by source.
   */
  readonly via?: AnyPgColumn | null;
  /**
   * The record of an area the row belongs to (the Compensation Review of a planning row), by its
   * subject kind: an area Grant bound to a record of that kind reaches only that record's rows. An
   * area passes it on every read of rows that belong to such a record; none: the read is not
   * filtered by record.
   */
  readonly resource?: { readonly kind: SubjectKind | string; readonly column: AnyPgColumn } | null;
}

/** What the area's query adds to its `select`; the module reads and then removes them. */
export interface AccessColumns {
  readonly accessRules: SQL<string[]>;
  readonly accessPersonId: AnyPgColumn;
}

const ACCESS_KEYS = ['accessRules', 'accessPersonId'] as const;
type AccessKey = (typeof ACCESS_KEYS)[number];

/**
 * A row as the area receives it: its id, and every other field it selected unless the rule the row
 * is read under lacks one of the field's classes; `accessHidden` names what was removed, and
 * `allowedBy` what allowed the row.
 */
export type ProjectedRow<R extends { id: Id }> = Pick<R, 'id'> & Partial<Omit<R, 'id' | AccessKey | 'allowedBy'>> & {
  readonly accessHidden: readonly string[];
  /**
   * The one rule or Grant the row was read under: `self`, `reporting_line`, `involvement` with the
   * rule's id, `grant` or `break_glass` with the Grant's id. Not enumerable: read it from the row;
   * a view built by spreading the row does not carry it to a client.
   */
  readonly allowedBy: RowAllowedBy;
  /**
   * Present only on a row read under an Involvement Rule: the rule's id and the actor's role on
   * the record, so that the area narrows the fields by the record's stage.
   */
  readonly accessInvolvement?: InvolvementReading;
};

/** The Involvement Rule a row was read under and the actor's role on it. */
export interface InvolvementReading {
  readonly rule: string;
  readonly role: string;
}

export interface AccessRead<R extends { id: Id }> {
  /** Also log returned classes that the audit kernel does not log by default. */
  readonly logAllClasses?: boolean;
  /** The Host Permission the read uses (`huvela.people.view`). */
  readonly capability: PermissionCode;
  /** The kind of the rows' `id`, for the access log. */
  readonly subjectKind: SubjectKind | string;
  readonly subject: SubjectColumns;
  /** The tables whose classified columns the selected fields come from. */
  readonly tables: AnyTenantTable | readonly AnyTenantTable[];
  /** Classes of selected fields that are not table columns of the same name. */
  readonly fields?: Readonly<Record<string, readonly DataClass[]>>;
  /** Default `read`. An export is allowed only when one Grant covers every class of every row. */
  readonly purpose?: ReadPurpose;
  /** The record is readable only by its subject: no Grant, profile or break-glass opens it. */
  readonly selfOnly?: boolean;
  /** Restrict this read to the population covered by a clinical professional Grant. */
  readonly clinicalGrantsOnly?: boolean;
  /** Written to the access log with every class returned. */
  readonly reason?: string | null;
  /** The area requires a reason for this read (retained-restricted records). */
  readonly requireReason?: boolean;
  /** The filters of a list (codes and ids), kept in the access log when it names too many subjects. */
  readonly describe?: QueryDescriptor;
  /** The area's query: `where` goes into its condition, `select` into its selection. */
  query(scope: { readonly where: SQL; readonly select: AccessColumns }): Promise<readonly R[]>;
}

export interface PopulationRequest {
  readonly capability: PermissionCode;
  /** The kind of the counted records, for an Involvement Rule registered for it (with `subject.record`). */
  readonly subjectKind?: SubjectKind | string | null;
  readonly subject: SubjectColumns;
  readonly selfOnly?: boolean;
}

export interface WriteRequest {
  readonly capability: PermissionCode;
  /** Whom the write is about: the Person, and the relationship and its Legal Entity when it is about one. */
  readonly subject: {
    readonly personId: Id | null;
    readonly relationshipId?: Id | null;
    readonly legalEntityId?: Id | null;
    /** The subject's own unit (a reach row's), reached by a Grant over it or a unit above it. */
    readonly unitId?: Id | null;
    /** The subject's reach source: given, the capability must travel through it. */
    readonly via?: string | null;
    /** The area record the write belongs to: given, an area Grant bound to a record of its kind must be bound to this one. */
    readonly resource?: { readonly kind: SubjectKind | string; readonly id: Id } | null;
  };
  /** Every class the write touches. */
  readonly classes: readonly DataClass[];
  readonly selfOnly?: boolean;
}

export interface AccessDecision {
  readonly allowedBy: AllowedBy;
}

/** The rules that may allow a request and the actor's context, before any SQL is built. */
export interface Candidates {
  readonly context: AccessContext;
  readonly candidates: readonly CandidateRule[];
  /** The Grants needing an Acceptance whose holder gave it. */
  readonly accepted: readonly Id[];
  /** Whether the actor's Actor Stage keeps them from the capability whatever the rules say. */
  readonly outsideStage: boolean;
}

export interface Scope {
  readonly context: AccessContext;
  readonly rules: readonly { readonly rule: CandidateRule; readonly predicate: SQL }[];
  readonly accepted: readonly Id[];
  /** Whether the actor's Actor Stage keeps them from the capability whatever the rules say. */
  readonly outsideStage: boolean;
}

/**
 * The actor's own Person and reporting line as a condition on the subject columns, for a Grant that
 * excludes them. A subject without a relationship column cannot be told apart from a report, so
 * every row of it counts as the actor's line.
 */
async function ownLineOf(ctx: OperationContext, context: AccessContext, subject: SubjectColumns): Promise<SQL> {
  const parts: SQL[] = [];
  if (context.personId !== null) parts.push(sql`${subject.person} = ${context.personId}`);
  if (context.relationshipIds.length > 0) {
    if (!subject.relationship) return sql`true`;
    parts.push(await people(ctx).reportingLineWhere(ctx, { managerRelationshipIds: context.relationshipIds, on: context.today, column: subject.relationship }));
  }
  if (parts.length === 0) return sql`false`;
  return sql`coalesce((${sql.join(parts, sql` or `)}), false)`;
}

/** The rows of the sources a capability travels through, when the subject names its source. */
function viaOf(capability: string, subject: SubjectColumns): SQL | null {
  if (!subject.via) return null;
  return sql`coalesce(${inArray(subject.via, [...capabilityTravelsVia(capability)])}, false)`;
}

/** The SQL condition of one rule's population over the subject columns, for a read or write under `capability`. */
export async function predicateOf(ctx: OperationContext, context: AccessContext, rule: CandidateRule, subject: SubjectColumns, capability: string): Promise<SQL> {
  let predicate = await populationOf(ctx, context, rule, subject);
  if (rule.population.kind === 'grant' && rule.population.excludeOwnLine) predicate = sql`(${predicate} and not ${await ownLineOf(ctx, context, subject)})`;
  const via = viaOf(capability, subject);
  return via ? sql`(${via} and ${predicate})` : predicate;
}

/**
 * A Grant's units as a condition on the subject: the relationship placed in one of them or under
 * one today, or the row's own unit being one of them or under one.
 */
async function unitsOf(ctx: OperationContext, context: AccessContext, unitIds: readonly Id[], subject: SubjectColumns): Promise<SQL> {
  const parts: SQL[] = [];
  if (subject.relationship) {
    parts.push(sql`coalesce(${await people(ctx).inUnitsWhere(ctx, { unitIds, on: context.today, column: subject.relationship })}, false)`);
  }
  if (subject.unit) {
    const under = await unitsUnder(ctx, unitIds, context.today);
    if (under.length > 0) parts.push(sql`coalesce(${inArray(subject.unit, [...under])}, false)`);
  }
  if (parts.length === 0) return sql`false`;
  return parts.length === 1 ? parts[0]! : sql`(${sql.join(parts, sql` or `)})`;
}

async function populationOf(ctx: OperationContext, context: AccessContext, rule: CandidateRule, subject: SubjectColumns): Promise<SQL> {
  const population = rule.population;
  if (population.kind === 'self') return sql`${subject.person} = ${context.personId}`;
  if (population.kind === 'involvement') return involvementOf(ctx, context, population, subject);
  if (population.kind === 'reporting_line') {
    if (!subject.relationship) return sql`false`;
    return people(ctx).reportingLineWhere(ctx, { managerRelationshipIds: context.relationshipIds, on: context.today, column: subject.relationship });
  }
  const parts: SQL[] = [];
  if (population.legalEntityIds !== null) {
    parts.push(subject.legalEntity && population.legalEntityIds.length > 0 ? inArray(subject.legalEntity, [...population.legalEntityIds]) : sql`false`);
  }
  if (population.unitIds !== null) parts.push(await unitsOf(ctx, context, population.unitIds, subject));
  if (population.populationKind) parts.push(await areaPopulationOf(ctx, population.populationKind, subject));
  if (population.resource && subject.resource && String(subject.resource.kind) === population.resource.kind) {
    parts.push(sql`coalesce(${subject.resource.column} = ${population.resource.id}, false)`);
  }
  if (parts.length === 0) return sql`true`;
  return sql`(${sql.join(parts, sql` and `)})`;
}

/**
 * The members of an area's population kind as a condition on the subject: the area's SQL, its two
 * columns renamed by position, matched on the Person and, when the member names one and the row has
 * one, the relationship. A kind no longer registered reaches nobody.
 */
async function areaPopulationOf(ctx: OperationContext, kind: AreaPopulation, subject: SubjectColumns): Promise<SQL> {
  const registered = populationKindOf(kind.code);
  if (registered === null) return sql`false`;
  const members = await registered.members(ctx, kind.ref);
  const relationship = subject.relationship
    ? sql` and ("access_population"."relationship_id" is null or ${subject.relationship} is null or "access_population"."relationship_id"::uuid = ${subject.relationship})`
    : sql``;
  return sql`exists (select 1 from (${members}) as "access_population"("person_id", "relationship_id")
    where "access_population"."person_id"::uuid = ${subject.person}${relationship})`;
}

/**
 * The records the actor is a member of in one role of an Involvement Rule today, as a condition on
 * the record column: the rule's memberships SQL, its four columns renamed by position, filtered by
 * role and by the half-open interval of days.
 */
async function involvementOf(
  ctx: OperationContext,
  context: AccessContext,
  population: Extract<CandidateRule['population'], { kind: 'involvement' }>,
  subject: SubjectColumns,
): Promise<SQL> {
  const members = membersOf(population.rule);
  if (!subject.record || context.personId === null || members === null) return sql`false`;
  const memberships = await members(ctx, context.personId);
  return sql`${subject.record} in (select "access_member"."record_id" from (${memberships}) as "access_member"("record_id", "role", "valid_from", "valid_to")
    where "access_member"."role" = ${population.role}
      and ("access_member"."valid_from" is null or "access_member"."valid_from" <= ${context.today})
      and ("access_member"."valid_to" is null or "access_member"."valid_to" > ${context.today}))`;
}

interface ScopeInput {
  readonly capability: PermissionCode;
  readonly action: AccessAction;
  readonly purpose: ReadPurpose;
  readonly selfOnly: boolean;
  readonly clinicalGrantsOnly?: boolean;
  /** The kind of the records read, for the Involvement Rules registered for it; none: no Involvement Rule applies. */
  readonly subjectKind?: SubjectKind | string | null;
}

/** The rules that may allow a request; `no_permission` without the capability. */
export async function candidatesFor(ctx: OperationContext, input: ScopeInput): Promise<Candidates> {
  if (!ctx.can(input.capability)) throw noPermission(input.capability);
  const context = await accessContext(ctx);
  if (!stageAllows(capabilityStages(input.capability), context.stage)) return { context, candidates: [], accepted: [], outsideStage: true };
  const now = ctx.clock.now();
  const grants = context.grants.filter(grant => grant.capabilities.includes(input.capability));
  const accepted = await acceptedGrantIds(ctx, { grants, personId: context.personId, now });
  const candidates = candidateRules({
    capability: input.capability,
    action: input.action,
    purpose: input.purpose,
    selfOnly: input.selfOnly,
    can: code => ctx.can(code as PermissionCode),
    rules: capabilityRules(input.capability),
    linked: context.personId !== null,
    hasRelationships: context.relationshipIds.length > 0,
    grants: context.grants,
    acceptedGrantIds: accepted,
    involvement: involvementRulesFor(input.capability, input.subjectKind === undefined || input.subjectKind === null ? null : String(input.subjectKind)),
    now,
  });
  const clinical = new Set(context.grants.filter(grant => grant.clinical).map(grant => grant.id));
  return { context, candidates: input.clinicalGrantsOnly ? candidates.filter(rule => 'grantId' in rule.allowedBy && clinical.has(rule.allowedBy.grantId)) : candidates, accepted, outsideStage: false };
}

/** The refusal of a capability the actor's stage does not open. */
export function refuseStage(scope: Pick<Scope, 'context' | 'outsideStage'>): void {
  if (scope.outsideStage) throw noAccess('stage', { stage: scope.context.stage ?? '' });
}

/** The rules that may allow a request, each with its population as SQL over the subject columns. */
export async function openScope(ctx: OperationContext, input: ScopeInput & { subject: SubjectColumns }): Promise<Scope> {
  const { context, candidates, accepted, outsideStage } = await candidatesFor(ctx, input);
  const rules = [];
  for (const rule of candidates) rules.push({ rule, predicate: await predicateOf(ctx, context, rule, input.subject, input.capability) });
  return { context, rules, accepted, outsideStage };
}

export const whereOf = (scope: Pick<Scope, 'rules'>): SQL => (scope.rules.length === 0 ? sql`false` : or(...scope.rules.map(item => item.predicate))!);

function rulesColumn(scope: Scope): SQL<string[]> {
  if (scope.rules.length === 0) return sql<string[]>`array[]::text[]`;
  const cases = scope.rules.map(item => sql`case when ${item.predicate} then ${item.rule.key} end`);
  return sql<string[]>`array_remove(array[${sql.join(cases, sql`, `)}]::text[], null)`;
}

/**
 * The population predicate alone: for a count or an existence check, never to read fields. Outside
 * the actor's stage it is `false`: nobody is counted.
 */
export async function population(ctx: OperationContext, request: PopulationRequest): Promise<SQL> {
  return whereOf(await openScope(ctx, {
    capability: request.capability,
    action: 'read',
    purpose: 'read',
    selfOnly: request.selfOnly ?? false,
    subjectKind: request.subjectKind ?? null,
    subject: request.subject,
  }));
}

/** The classes of each selected field, by the property name the query gives it. */
function fieldClassMap(tables: readonly AnyTenantTable[], extra: Readonly<Record<string, readonly DataClass[]>>): Map<string, readonly DataClass[]> {
  const map = new Map<string, readonly DataClass[]>();
  for (const table of tables) {
    const byColumn = dataClassesOf(table);
    for (const [property, column] of Object.entries(getTableColumns(table))) {
      const classes = byColumn[column.name];
      if (classes) map.set(property, [...new Set([...(map.get(property) ?? []), ...classes])]);
    }
  }
  for (const [property, classes] of Object.entries(extra)) map.set(property, classes);
  return map;
}

const present = (value: unknown) => value !== null && value !== undefined;

/**
 * Reads personal data: runs the area's query inside the actor's population, removes from each row
 * the fields its rule does not allow, and logs the sensitive classes returned (every class, when a
 * reason was given). Without the capability it is `no_permission`; outside the actor's stage
 * `no_access` (rule `access.stage`); outside every population a row is simply not returned.
 */
export async function readWithAccess<R extends { id: Id }>(ctx: OperationContext, request: AccessRead<R>): Promise<ProjectedRow<R>[]> {
  const reason = request.reason?.trim() || null;
  if (request.requireReason && reason === null) throw refuse('invalid_input', 'reason_required', ['reason']);
  const purpose = request.purpose ?? 'read';
  const scope = await openScope(ctx, {
    capability: request.capability,
    action: 'read',
    purpose,
    selfOnly: request.selfOnly ?? false,
    subjectKind: request.subjectKind,
    clinicalGrantsOnly: request.clinicalGrantsOnly,
    subject: request.subject,
  });
  refuseStage(scope);
  const actorPersonId = scope.context.personId;
  const rows = await request.query({ where: whereOf(scope), select: { accessRules: rulesColumn(scope), accessPersonId: request.subject.person } });
  const classesOf = fieldClassMap(Array.isArray(request.tables) ? request.tables : [request.tables as AnyTenantTable], request.fields ?? {});
  const byKey = new Map(scope.rules.map(item => [item.rule.key, item.rule]));
  const breakGlassIds = new Set(scope.context.grants.filter(grant => grant.kind === 'break_glass').map(grant => grant.id));
  const breakGlass = (grantId: Id) => breakGlassIds.has(grantId);
  const logs = new Map<string, { rule: CandidateRule; ids: Id[]; personIds: Set<Id>; classes: Set<DataClass> }>();
  const projected: ProjectedRow<R>[] = [];

  for (const row of rows) {
    const record = row as unknown as Record<string, unknown>;
    const keys = (record.accessRules as string[] | null) ?? [];
    const aboutActor = actorPersonId !== null && record.accessPersonId === actorPersonId;
    const covering = keys.map(key => byKey.get(key))
      .filter((rule): rule is CandidateRule => rule !== undefined)
      .map(rule => (aboutActor ? asAboutActor(rule) : rule));
    const fields: FieldClasses[] = Object.keys(record)
      .filter(name => !(ACCESS_KEYS as readonly string[]).includes(name))
      .map(name => ({ name, classes: classesOf.get(name) ?? [] }));
    const decision = chooseRule(covering, fields);
    if (!decision) continue;
    if (purpose === 'export' && decision.hidden.length > 0) throw noAccess('export_not_covered');
    const out: Record<string, unknown> = { id: row.id };
    for (const name of decision.kept) out[name] = record[name];
    out.accessHidden = decision.hidden;
    const reach = decision.rule.population;
    if (reach.kind === 'involvement') out.accessInvolvement = { rule: reach.rule, role: reach.role };
    Object.defineProperty(out, 'allowedBy', { value: rowAllowedBy(decision.rule, breakGlass), enumerable: false });
    projected.push(out as unknown as ProjectedRow<R>);

    const returned = decision.kept.flatMap(name => (present(record[name]) ? classesOf.get(name) ?? [] : []));
    const log = logs.get(decision.rule.key) ?? { rule: decision.rule, ids: [], personIds: new Set<Id>(), classes: new Set<DataClass>() };
    log.ids.push(row.id);
    if (present(record.accessPersonId)) log.personIds.add(record.accessPersonId as Id);
    for (const item of returned) log.classes.add(item);
    logs.set(decision.rule.key, log);
  }

  for (const log of logs.values()) {
    const allowedBy = log.rule.allowedBy;
    if ('grantId' in allowedBy && log.classes.has('health_clinical') && scope.context.userId !== null) {
      const grant = scope.context.grants.find(item => item.id === allowedBy.grantId);
      if (grant && !grant.clinical) {
        await recordClinicalOpen(ctx, { grantId: grant.id, hostUserId: scope.context.userId, access: purpose, subjectCount: log.ids.length });
      }
    }
    await writeAccessLog(ctx, {
      allowedBy: log.rule.allowedBy,
      access: purpose,
      dataClasses: [...log.classes],
      subjects: { kind: request.subjectKind, ids: log.ids, personIds: [...log.personIds], query: { capability: request.capability, ...request.describe } },
      reason,
      ...(request.logAllClasses ? { logAllClasses: true } : {}),
    });
  }
  return projected;
}

/** A one-row stand-in for the subject of a write, so the population predicates can be evaluated on it. */
const accessSubject = pgTable('access_subject', {
  personId: uuid('person_id'),
  relationshipId: uuid('relationship_id'),
  legalEntityId: uuid('legal_entity_id'),
  unitId: uuid('unit_id'),
  via: text('via'),
  resourceId: uuid('resource_id'),
});

/**
 * Whether the actor may change data of these classes about this subject, and under which rule.
 * Throws `no_permission` without the capability, and `no_access` naming the rule otherwise:
 * `stage` (the actor's Actor Stage does not open the capability), `no_self_write` (a Grant never authorises a write about oneself), `outside_population` or
 * `classes_not_covered`.
 */
export async function authorize(ctx: OperationContext, request: WriteRequest): Promise<AccessDecision> {
  const subject: SubjectColumns = {
    person: accessSubject.personId,
    relationship: accessSubject.relationshipId,
    legalEntity: accessSubject.legalEntityId,
    ...(request.subject.unitId === undefined ? {} : { unit: accessSubject.unitId }),
    ...(request.subject.via === undefined ? {} : { via: accessSubject.via }),
    ...(request.subject.resource ? { resource: { kind: request.subject.resource.kind, column: accessSubject.resourceId } } : {}),
  };
  const scope = await openScope(ctx, { capability: request.capability, action: 'write', purpose: 'read', selfOnly: request.selfOnly ?? false, subject });
  refuseStage(scope);
  let covering: CandidateRule[] = [];
  if (scope.rules.length > 0) {
    const { personId, relationshipId = null, legalEntityId = null, unitId = null, via = null } = request.subject;
    const resourceId = request.subject.resource?.id ?? null;
    const values = sql`(values (${personId}::uuid, ${relationshipId}::uuid, ${legalEntityId}::uuid, ${unitId}::uuid, ${via}::text, ${resourceId}::uuid))`;
    const result = await ctx.tx.execute(sql`select ${rulesColumn(scope)} as rules from ${values} as "access_subject"("person_id", "relationship_id", "legal_entity_id", "unit_id", "via", "resource_id")`);
    const rows = (Array.isArray(result) ? result : (result as { rows: unknown[] }).rows) as { rules: string[] }[];
    const keys = rows[0]?.rules ?? [];
    covering = scope.rules.filter(item => keys.includes(item.rule.key)).map(item => item.rule);
  }
  const aboutSelf = scope.context.personId !== null && request.subject.personId === scope.context.personId;
  const decision = decideWrite({ covering, classes: request.classes, aboutSelf });
  if ('refused' in decision) throw noAccess(decision.refused);
  return decision;
}
