/**
 * The relationships sheet (`people.relationships`; ADR 0018): one row per Employment Relationship
 * with its current facts, matched by Legal Entity and Registration Number.
 *
 * - The Person is named by their primary Identifier (stored, or created by the Persons sheet of the
 *   same run); the Legal Entity, Establishment, unit, Job, Cost Centres and External Party by their
 *   natural keys, each from the database or from an earlier sheet of the run.
 * - The Opening State is written without a Movement (`opening-state.ts`): status from the real
 *   admission date, every other group from the cutover date or the per-fact "since" date.
 * - An ended relationship carries its last day, end reason, last unit and Job; a predecessor inside
 *   the file (or already stored) is linked, one outside Huvela is kept as text. A row whose record
 *   would already be past retention is imported with a warning.
 * - A second run of the same file finds everything unchanged. Before go-live a changed value of a
 *   relationship an earlier run imported is rewritten from its first day; a relationship created
 *   in Huvela by a hire is never changed through a file.
 * - The reporting line is not here: the managers sheet is a second pass, once every relationship
 *   exists.
 */
import { and, eq } from 'drizzle-orm';
import { recordAuditEvent } from '../../../kernel/audit';
import { catalogItems } from '../../../kernel/catalog';
import { dataset } from '../../../kernel/country';
import { type OperationContext, defineCommand } from '../../../kernel/http';
import { type Id, newId } from '../../../kernel/ids';
import {
  type CellValue, type FieldChange, type RecordRef, type RowIssue, type RowPlan, type SheetColumn, type SheetContext, type SheetDefinition, type StagedRow,
  commandStep, planRows,
} from '../../../kernel/import';
import { WORK_ARRANGEMENTS } from '../../../kernel/people-port';
import { type LegalEntityView, listEstablishments, listLegalEntities, listWorkLocations } from '../../../kernel/structure';
import { LocalDate, TimeZone, today } from '../../../kernel/time';
import { codeKey, orgReferences, unitPathKey } from '../../org';
import { RELATIONSHIP_KINDS, type RelationshipKind } from '../relationships/core/domain/traits';
import { movementReason } from '../relationships/core/catalogs';
import { relationshipKind } from '../relationships/core/kinds';
import { CONTRACT_TYPES } from '../relationships/core/ports';
import { type RelationshipRow, findRelationship, updateRelationship } from '../relationships/core/rows';
import { SUCCESSION_KINDS, type SuccessionKind, peopleRelationship } from '../relationships/core/schema';
import { relationshipPortFor } from '../relationships/core/serving';
import {
  type EntityKey, KEY, type PersonKey, SHEETS, column, compact, dateOf, entityKeyOf, entityOf, isIssue, issueOf, refusal, required, subjectOf, text,
} from './cells';
import { OPENING_GROUPS, type OpeningGroup, type OpeningPlan, endedBeforeCutover, isOpeningProblem, openingPlan, parseAllocation, pastRetention } from './domain/opening-state';
import { groupChanges, updateOpeningState, validateOpening, wasImported, writeOpeningState } from './opening-state';
import { partyByKey } from './parties-sheet';
import { personByIdentifier } from './persons-sheet';

const SHEET = 'relationships';
const EMPLOYMENT = { dataClass: 'employment' as const };
const DIRECTORY = { dataClass: 'directory' as const };
/** The retention rule of the personnel record in the packs' `privacy.retention-minima` dataset. */
const PERSONNEL_RETENTION = 'labour.records';
const RETENTION_MINIMA = 'privacy.retention-minima';

export const RELATIONSHIP_COLUMNS: readonly SheetColumn[] = [
  column(SHEET, 'person_identifier_scheme', 'text', { required: true, maxLength: 40 }),
  column(SHEET, 'person_identifier_value', 'text', { required: true, maxLength: 64, dataClass: 'personal_identity' }),
  column(SHEET, 'person_identifier_country', 'text', { maxLength: 2, dataClass: 'personal_identity' }),
  column(SHEET, 'legal_entity_country', 'text', { required: true, maxLength: 2 }),
  column(SHEET, 'legal_entity_tax_id', 'text', { required: true, maxLength: 40 }),
  column(SHEET, 'registration_number', 'text', { required: true, maxLength: 40, ...EMPLOYMENT }),
  column(SHEET, 'kind', 'option', { required: true, options: RELATIONSHIP_KINDS, ...EMPLOYMENT }),
  column(SHEET, 'admission_date', 'date', { required: true, ...EMPLOYMENT }),
  column(SHEET, 'last_day', 'date', EMPLOYMENT),
  column(SHEET, 'end_reason', 'text', { maxLength: 40, ...EMPLOYMENT }),
  column(SHEET, 'predecessor_registration_number', 'text', { maxLength: 40, ...EMPLOYMENT }),
  column(SHEET, 'predecessor_legal_entity_country', 'text', { maxLength: 2 }),
  column(SHEET, 'predecessor_legal_entity_tax_id', 'text', { maxLength: 40 }),
  column(SHEET, 'predecessor_text', 'text', { maxLength: 200, ...EMPLOYMENT }),
  column(SHEET, 'succession_kind', 'option', { options: SUCCESSION_KINDS, ...EMPLOYMENT }),
  column(SHEET, 'recognised_service_from', 'date', EMPLOYMENT),
  column(SHEET, 'worker_category', 'text', { maxLength: 40, ...EMPLOYMENT }),
  column(SHEET, 'contract_type', 'option', { options: CONTRACT_TYPES, ...EMPLOYMENT }),
  column(SHEET, 'contract_subtype', 'text', { maxLength: 40, ...EMPLOYMENT }),
  column(SHEET, 'planned_end', 'date', EMPLOYMENT),
  column(SHEET, 'weekly_hours', 'decimal', EMPLOYMENT),
  column(SHEET, 'full_time_equivalent', 'decimal', EMPLOYMENT),
  column(SHEET, 'external_party_country', 'text', { maxLength: 2, ...EMPLOYMENT }),
  column(SHEET, 'external_party_tax_id', 'text', { maxLength: 40, ...EMPLOYMENT }),
  column(SHEET, 'service_description', 'text', { maxLength: 2000, ...EMPLOYMENT }),
  column(SHEET, 'contract_since', 'date', EMPLOYMENT),
  column(SHEET, 'establishment_registration_number', 'text', { maxLength: 40, ...EMPLOYMENT }),
  column(SHEET, 'work_location', 'text', { maxLength: 200, ...EMPLOYMENT }),
  column(SHEET, 'arrangement', 'option', { options: WORK_ARRANGEMENTS, ...EMPLOYMENT }),
  column(SHEET, 'work_setting_since', 'date', EMPLOYMENT),
  column(SHEET, 'unit_path', 'text', { maxLength: 1000, ...EMPLOYMENT }),
  column(SHEET, 'job_code', 'text', { maxLength: 40, ...EMPLOYMENT }),
  column(SHEET, 'function_job_code', 'text', { maxLength: 40, ...EMPLOYMENT }),
  column(SHEET, 'assignment_since', 'date', EMPLOYMENT),
  column(SHEET, 'cost_allocation', 'text', { maxLength: 400, ...EMPLOYMENT }),
  column(SHEET, 'cost_allocation_since', 'date', EMPLOYMENT),
  column(SHEET, 'work_email', 'text', { maxLength: 254, ...DIRECTORY }),
  column(SHEET, 'work_phone', 'text', { maxLength: 40, ...DIRECTORY }),
];

/** One row as the commands take it: natural keys only, resolved again at commit. */
export interface RelationshipRowInput {
  readonly person: PersonKey;
  readonly legalEntity: EntityKey;
  readonly registrationNumber: string;
  readonly kind: RelationshipKind;
  readonly admission: LocalDate;
  readonly lastDay: LocalDate | null;
  readonly endReason: string | null;
  readonly predecessor: { readonly registrationNumber: string; readonly legalEntity: EntityKey } | { readonly text: string } | null;
  readonly successionKind: SuccessionKind | null;
  readonly recognisedServiceFrom: LocalDate | null;
  readonly contractTerms: {
    readonly category: string | null;
    readonly contractType: string | null;
    readonly contractSubtype: string | null;
    readonly plannedEnd: LocalDate | null;
    readonly weeklyHours: string | null;
    readonly fullTimeEquivalent: string | null;
    readonly externalParty: EntityKey | null;
    readonly serviceDescription: string | null;
  };
  readonly workSetting: { readonly establishmentRegistration: string; readonly workLocation: string | null; readonly arrangement: string | null } | null;
  readonly assignment: { readonly unitPath: string; readonly jobCode: string; readonly functionJobCode: string | null } | null;
  readonly costAllocation: string | null;
  readonly since: Readonly<Partial<Record<OpeningGroup, LocalDate | null>>>;
  readonly workEmail: string | null;
  readonly workPhone: string | null;
  readonly cutover: LocalDate;
  readonly origin: { readonly importRunId: Id };
}

function rowInput(values: Readonly<Record<string, CellValue>>, context: SheetContext): RelationshipRowInput {
  const legalEntity = entityKeyOf(values) as EntityKey;
  const predecessorNumber = text(values.predecessor_registration_number);
  const predecessorEntity = entityKeyOf(values, 'predecessor_legal_entity');
  const predecessorText = text(values.predecessor_text);
  const party = entityKeyOf(values, 'external_party');
  const establishment = text(values.establishment_registration_number);
  const unitPath = text(values.unit_path);
  const jobCode = text(values.job_code);
  return {
    person: { scheme: required(values.person_identifier_scheme), issuingCountry: text(values.person_identifier_country)?.toUpperCase() ?? null, value: required(values.person_identifier_value) },
    legalEntity,
    registrationNumber: required(values.registration_number),
    kind: required(values.kind) as RelationshipKind,
    admission: dateOf(values.admission_date)!,
    lastDay: dateOf(values.last_day),
    endReason: text(values.end_reason),
    predecessor: predecessorNumber !== null
      ? { registrationNumber: predecessorNumber, legalEntity: predecessorEntity !== null && predecessorEntity !== 'incomplete' ? predecessorEntity : legalEntity }
      : predecessorText !== null ? { text: predecessorText } : null,
    successionKind: (text(values.succession_kind) as SuccessionKind | null) ?? null,
    recognisedServiceFrom: dateOf(values.recognised_service_from),
    contractTerms: {
      category: text(values.worker_category),
      contractType: text(values.contract_type),
      contractSubtype: text(values.contract_subtype),
      plannedEnd: dateOf(values.planned_end),
      weeklyHours: text(values.weekly_hours),
      fullTimeEquivalent: text(values.full_time_equivalent),
      externalParty: party !== null && party !== 'incomplete' ? party : null,
      serviceDescription: text(values.service_description),
    },
    workSetting: establishment !== null ? { establishmentRegistration: establishment, workLocation: text(values.work_location), arrangement: text(values.arrangement) } : null,
    assignment: unitPath !== null && jobCode !== null ? { unitPath, jobCode, functionJobCode: text(values.function_job_code) } : null,
    costAllocation: text(values.cost_allocation),
    since: {
      contract_terms: dateOf(values.contract_since),
      work_setting: dateOf(values.work_setting_since),
      assignment: dateOf(values.assignment_since),
      cost_allocation: dateOf(values.cost_allocation_since),
    },
    workEmail: text(values.work_email)?.toLowerCase() ?? null,
    workPhone: text(values.work_phone),
    cutover: context.cutoverDate,
    origin: context.origin,
  };
}

/** How a row's references are looked up: from the database only (at commit), or also from the run (while validating). */
interface Lookup {
  readonly fromRun: SheetContext['fromRun'] | null;
  /** The row's position and the positions of the file's rows by match key, to tell a predecessor later in the file. */
  readonly position?: { readonly at: number; readonly byKey: ReadonlyMap<string, number> };
}

/** A row with every reference found, or the issues that refuse it. */
interface Resolved {
  readonly personId: Id | null;
  readonly entity: LegalEntityView | null;
  readonly predecessorId: Id | null;
  readonly proposed: Partial<Record<OpeningGroup, unknown>>;
  /** Groups naming a record an earlier sheet of the run will create: checked at commit. */
  readonly pending: Set<OpeningGroup>;
  readonly issues: RowIssue[];
}

const relationshipKey = (key: EntityKey, number: string) => `${key.country}|${compact(key.taxId)}|${compact(number)}`;

async function relationshipByNumber(ctx: OperationContext, legalEntityId: Id, number: string): Promise<RelationshipRow | null> {
  const rows = await ctx.tx.select().from(peopleRelationship)
    .where(and(eq(peopleRelationship.organizationId, ctx.organization.id), eq(peopleRelationship.legalEntityId, legalEntityId)));
  return rows.find(row => row.registrationNumber !== null && compact(row.registrationNumber) === compact(number)) ?? null;
}

/** Finds every record a row names. Throws the pack's typed refusal for an invalid Identifier. */
async function resolve(ctx: OperationContext, input: RelationshipRowInput, plan: OpeningPlan, lookup: Lookup): Promise<Resolved> {
  const issues: RowIssue[] = [];
  const pending = new Set<OpeningGroup>();
  const proposed: Partial<Record<OpeningGroup, unknown>> = {};
  const inRun = (sheet: string, key: Readonly<Record<string, CellValue>>) => lookup.fromRun?.(sheet, key) ?? null;
  const planned = new Set(plan.facts.map(fact => fact.group));
  const fromOf = (group: OpeningGroup) => plan.facts.find(fact => fact.group === group)?.from ?? input.cutover;

  const { personId } = await personByIdentifier(ctx, input.person);
  if (personId === null && inRun(SHEETS.persons, { identifier_scheme: input.person.scheme, identifier_value: input.person.value }) === null) {
    issues.push(issueOf('person_identifier_value', 'person_unknown'));
  }
  const entities = await listLegalEntities(ctx, { includeInactive: true });
  const entity = entityOf(entities, input.legalEntity) ?? null;
  if (!entity && inRun(SHEETS.legalEntities, { country: input.legalEntity.country, tax_id: input.legalEntity.taxId }) === null) {
    issues.push(issueOf('legal_entity_tax_id', 'legal_entity_unknown'));
  }

  if (entity && input.endReason !== null) {
    const reasons = await catalogItems(ctx, { kind: movementReason.key, on: input.lastDay ?? input.cutover, legalEntityId: entity.id });
    if (!reasons.items.some(item => item.code === input.endReason)) issues.push(issueOf('end_reason', 'end_reason_unknown'));
  }

  // Contract terms (always proposed: the pack's defaults fill what the file leaves out).
  let externalPartyId: Id | null = null;
  if (input.contractTerms.externalParty) {
    const party = await partyByKey(ctx, input.contractTerms.externalParty);
    if (party) externalPartyId = party.id;
    else if (inRun(SHEETS.externalParties, { country: input.contractTerms.externalParty.country, tax_id: input.contractTerms.externalParty.taxId }) !== null) pending.add('contract_terms');
    else issues.push(issueOf('external_party_tax_id', 'external_party_unknown'));
  }
  const terms = input.contractTerms;
  const given = {
    category: terms.category,
    contractType: terms.contractType,
    contractSubtype: terms.contractSubtype,
    plannedEnd: terms.plannedEnd,
    weeklyHours: terms.weeklyHours,
    fullTimeEquivalent: terms.fullTimeEquivalent,
    serviceDescription: terms.serviceDescription,
    externalPartyId,
  };
  proposed.contract_terms = Object.fromEntries(Object.entries(given).filter(([, value]) => value !== null));

  // Work setting.
  if (input.workSetting && planned.has('work_setting')) {
    const setting = input.workSetting;
    if (!entity) pending.add('work_setting');
    else {
      const establishments = await listEstablishments(ctx, { legalEntityId: entity.id, on: fromOf('work_setting'), includeInactive: true });
      const establishment = establishments.find(item => compact(item.registrationNumber) === compact(setting.establishmentRegistration));
      if (!establishment) {
        const key = { legal_entity_country: input.legalEntity.country, legal_entity_tax_id: input.legalEntity.taxId, registration_number: setting.establishmentRegistration };
        if (inRun(SHEETS.establishments, key) !== null) pending.add('work_setting');
        else issues.push(issueOf('establishment_registration_number', 'establishment_unknown'));
      }
      else {
        let workLocationId: Id | null = null;
        if (setting.workLocation !== null) {
          const locations = await listWorkLocations(ctx, { includeInactive: false });
          const location = locations.find(item => (item.establishmentId === establishment.id || item.establishmentId === null) && item.name.trim().toLowerCase() === setting.workLocation!.trim().toLowerCase());
          if (!location) issues.push(issueOf('work_location', 'work_location_unknown'));
          else workLocationId = location.id;
        }
        proposed.work_setting = { establishmentId: establishment.id, workLocationId, ...(setting.arrangement ? { arrangement: setting.arrangement } : {}) };
      }
    }
  }
  else if (!endedBeforeCutover({ lastDay: input.lastDay, cutover: input.cutover })) {
    issues.push(issueOf('establishment_registration_number', 'work_setting_required'));
  }

  // Assignment and cost allocation, through the organisation's names.
  const refs = await orgReferences(ctx, { on: fromOf('assignment') });
  if (input.assignment) {
    const unitId = refs.units[unitPathKey(input.assignment.unitPath)];
    const jobId = refs.jobs[codeKey(input.assignment.jobCode)];
    const functionJobId = input.assignment.functionJobCode ? refs.jobs[codeKey(input.assignment.functionJobCode)] : null;
    const missing: [string, string, string, Readonly<Record<string, CellValue>>][] = [];
    if (!unitId) missing.push(['unit_path', 'unit_unknown', SHEETS.units, { path: input.assignment.unitPath }]);
    if (!jobId) missing.push(['job_code', 'job_unknown', SHEETS.jobs, { code: input.assignment.jobCode }]);
    if (input.assignment.functionJobCode && !functionJobId) missing.push(['function_job_code', 'job_unknown', SHEETS.jobs, { code: input.assignment.functionJobCode }]);
    for (const [columnCode, code, sheet, key] of missing) {
      if (inRun(sheet, key) !== null) pending.add('assignment');
      else issues.push(issueOf(columnCode, code));
    }
    if (missing.length === 0) proposed.assignment = { unitId, jobId, functionJobId: functionJobId ?? null };
  }
  else {
    issues.push(issueOf('unit_path', 'assignment_required'));
  }
  if (input.costAllocation !== null && planned.has('cost_allocation')) {
    const parsed = parseAllocation(input.costAllocation);
    if ('problem' in parsed) issues.push(issueOf('cost_allocation', parsed.problem));
    else {
      const allocationRefs = fromOf('cost_allocation') === fromOf('assignment') ? refs : await orgReferences(ctx, { on: fromOf('cost_allocation') });
      const shares: { costCentreId: Id; share: string }[] = [];
      for (const share of parsed.shares) {
        const costCentreId = allocationRefs.costCentres[codeKey(share.code)];
        if (costCentreId) shares.push({ costCentreId, share: share.share });
        else if (inRun(SHEETS.costCentres, { code: share.code }) !== null) pending.add('cost_allocation');
        else issues.push(issueOf('cost_allocation', 'cost_centre_unknown', { code: share.code }));
      }
      if (!pending.has('cost_allocation')) proposed.cost_allocation = { shares };
    }
  }

  // Predecessor: stored, earlier in the file, or outside Huvela as text.
  let predecessorId: Id | null = null;
  if (input.predecessor && 'registrationNumber' in input.predecessor) {
    const before = input.predecessor;
    const predecessorEntity = entityOf(entities, before.legalEntity);
    const stored = predecessorEntity ? await relationshipByNumber(ctx, predecessorEntity.id, before.registrationNumber) : null;
    if (stored) predecessorId = stored.id;
    else {
      const at = lookup.position?.byKey.get(relationshipKey(before.legalEntity, before.registrationNumber));
      if (at === undefined) issues.push(issueOf('predecessor_registration_number', 'predecessor_unknown'));
      else if (lookup.position && at >= lookup.position.at) issues.push(issueOf('predecessor_registration_number', 'predecessor_later_in_file'));
      else if (lookup.fromRun === null) issues.push(issueOf('predecessor_registration_number', 'predecessor_unknown'));
    }
    if (!input.successionKind) issues.push(issueOf('succession_kind', 'succession_kind_required'));
  }
  return { personId, entity, predecessorId, proposed, pending, issues };
}

/** The Opening State's dates for a row, or the issue that refuses it. */
function planOf(input: RelationshipRowInput): OpeningPlan | RowIssue {
  const groups: OpeningGroup[] = ['contract_terms'];
  if (input.workSetting) groups.push('work_setting');
  groups.push('assignment');
  if (input.costAllocation !== null) groups.push('cost_allocation');
  const plan = openingPlan({ admission: input.admission, lastDay: input.lastDay, cutover: input.cutover, groups, since: input.since });
  if (!isOpeningProblem(plan)) return plan;
  if (plan.problem === 'last_day_before_admission') return issueOf('last_day', plan.problem);
  return issueOf(`${plan.group === 'contract_terms' ? 'contract' : plan.group}_since`, plan.problem);
}

/** The checks of a row that do not depend on stored records. */
function rowProblems(input: RelationshipRowInput): RowIssue[] {
  const issues: RowIssue[] = [];
  if (input.lastDay === null && input.endReason !== null) issues.push(issueOf('end_reason', 'end_reason_without_last_day'));
  if (input.predecessor === null && input.successionKind !== null) issues.push(issueOf('succession_kind', 'succession_without_predecessor'));
  if (input.recognisedServiceFrom !== null && LocalDate.compare(input.recognisedServiceFrom, input.admission) > 0) issues.push(issueOf('recognised_service_from', 'recognised_service_after_admission'));
  if (input.workEmail !== null && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.workEmail)) issues.push(issueOf('work_email', 'email_format'));
  return issues;
}

/** The warning for an ended relationship whose personnel record would already be past retention. */
function retentionWarning(entity: LegalEntityView | null, input: RelationshipRowInput, today: LocalDate): RowIssue | null {
  if (!entity || input.lastDay === null) return null;
  const found = dataset<Readonly<Record<string, { readonly months: number }>>>(entity, RETENTION_MINIMA, today);
  const months = found.status === 'found' && Object.hasOwn(found.content, PERSONNEL_RETENTION) ? found.content[PERSONNEL_RETENTION]?.months ?? null : null;
  return pastRetention({ lastDay: input.lastDay, months, today }) ? issueOf('last_day', 'past_retention', { months: months ?? 0 }, 'warning') : null;
}

const todayOf = (ctx: OperationContext): LocalDate => today(ctx.clock, TimeZone.utc);

/** Resolves, validates and returns what a create or an update writes, refusing at the first issue (at commit). */
async function prepare(ctx: OperationContext, input: RelationshipRowInput, existing: RelationshipRow | null) {
  const plan = planOf(input);
  if (isIssue(plan)) throw refusal(plan);
  const resolved = await resolve(ctx, input, plan, { fromRun: null });
  const first = resolved.issues[0];
  if (first) throw refusal(first);
  const subject = { id: existing?.id ?? newId(), personId: resolved.personId!, legalEntityId: resolved.entity!.id, country: resolved.entity!.country, kind: input.kind };
  const validated = await validateOpening(ctx, { subject, plan, proposed: resolved.proposed, existing: existing !== null });
  const issue = validated.issues[0];
  if (issue) throw refusal(issue);
  return { plan, resolved, subject, validated };
}

/** Imports one relationship and writes its Opening State (no Movement). */
export const importRelationship = defineCommand('people.importRelationship', async (ctx, input: RelationshipRowInput) => {
  const { plan, resolved, subject, validated } = await prepare(ctx, input, null);
  const row = await writeOpeningState(ctx, {
    subject,
    registrationNumber: input.registrationNumber,
    admission: input.admission,
    lastDay: input.lastDay,
    endReason: input.endReason,
    predecessor: resolved.predecessorId ? { relationshipId: resolved.predecessorId } : input.predecessor && 'text' in input.predecessor ? { text: input.predecessor.text } : null,
    successionKind: input.successionKind,
    recognisedServiceFrom: input.recognisedServiceFrom,
    workEmail: input.workEmail,
    workPhone: input.workPhone,
    plan,
    values: validated.values,
    origin: input.origin,
  });
  return { id: row.id, version: row.version, personId: row.personId, legalEntityId: row.legalEntityId };
});

/** Rewrites what changed in an imported relationship (before go-live). Send the relationship's version. */
export const updateImportedRelationship = defineCommand('people.updateImportedRelationship', async (ctx, input: RelationshipRowInput & { readonly relationshipId: Id }) => {
  const row = await findRelationship(ctx, input.relationshipId, { lock: true });
  ctx.expectVersion(row.version);
  const { plan, validated } = await prepare(ctx, input, row);
  const changed = Object.fromEntries(Object.entries(validated.values).filter(([code, value]) => groupChanges(code as OpeningGroup, validated.before[code as OpeningGroup], value).length > 0));
  const updated = await updateOpeningState(ctx, { relationship: row, lastDay: input.lastDay, endReason: input.endReason, workEmail: input.workEmail, workPhone: input.workPhone, plan, values: changed, origin: input.origin });
  return { id: updated.id, version: updated.version };
});

/**
 * Undoes an imported relationship for a revert: it is cancelled (its rows stay as history, marked
 * as written by the run). Send the version the commit left; a relationship changed since refuses.
 */
export const revertImportedRelationship = defineCommand('people.revertImportedRelationship', async (ctx, input: { id: Id }) => {
  const row = await findRelationship(ctx, input.id, { lock: true });
  ctx.expectVersion(row.version);
  const cancelled = await updateRelationship(ctx, row, { recordState: 'cancelled', cancelledAt: ctx.clock.now(), cancelReason: 'import_reverted' });
  await recordAuditEvent(ctx, {
    action: 'people.relationship.import_reverted',
    subject: { kind: relationshipKind, id: row.id, personId: row.personId, legalEntityId: row.legalEntityId, employmentRelationshipId: row.id },
    reason: 'import_reverted',
    changes: [{ table: peopleRelationship, id: row.id, fields: [{ column: peopleRelationship.recordState, from: row.recordState, to: 'cancelled' }] }],
  });
  return { id: cancelled.id, version: cancelled.version };
});

/** The preview's diff of an update: the groups' own changed fields, and the relationship's columns. */
function updateChanges(row: RelationshipRow, input: RelationshipRowInput, validated: { values: Partial<Record<OpeningGroup, unknown>>; before: Partial<Record<OpeningGroup, unknown>> }): FieldChange[] {
  const changes: FieldChange[] = [];
  for (const [code, value] of Object.entries(validated.values)) {
    for (const entry of groupChanges(code as OpeningGroup, validated.before[code as OpeningGroup], value)) {
      changes.push({ column: `${code}.${entry.field}`, from: cell(entry.before), to: cell(entry.after) });
    }
  }
  if (input.lastDay !== null && row.endDate === null) changes.push({ column: 'last_day', from: null, to: input.lastDay });
  if (input.workEmail !== null && input.workEmail !== row.workEmail) changes.push({ column: 'work_email', from: row.workEmail, to: input.workEmail });
  if (input.workPhone !== null && input.workPhone !== row.workPhone) changes.push({ column: 'work_phone', from: row.workPhone, to: input.workPhone });
  return changes;
}

const cell = (value: unknown): CellValue => (value === null || value === undefined ? null : typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' ? value : JSON.stringify(value));

/** Plans one row while validating or at commit. */
async function planRelationship(ctx: OperationContext, row: StagedRow, context: SheetContext, position: Lookup['position']): Promise<RowPlan> {
  const input = rowInput(row.values, context);
  const problems = rowProblems(input);
  if (problems.length > 0) return { issues: problems };
  const plan = planOf(input);
  if (isIssue(plan)) return { issues: [plan] };
  const resolved = await resolve(ctx, input, plan, { fromRun: context.fromRun, ...(position ? { position } : {}) });
  if (resolved.issues.length > 0) return { issues: resolved.issues };
  const subject = subjectOf(resolved.personId, resolved.entity?.id ?? null);
  const existing = resolved.entity ? await relationshipByNumber(ctx, resolved.entity.id, input.registrationNumber) : null;
  const created = { created: (result: { id: Id; version: number }) => ({ kind: 'employment_relationship', id: result.id, version: result.version }) };
  if (!existing) {
    // A Person or Legal Entity an earlier sheet of the run creates is checked under a placeholder id:
    // the contract terms depend only on the country's pack; the placement groups, which compare
    // records of the Legal Entity, and values naming records the run creates wait for the commit.
    const skip = new Set<OpeningGroup>(resolved.pending);
    if (resolved.entity === null) {
      for (const group of OPENING_GROUPS.filter(code => code !== 'contract_terms')) skip.add(group);
    }
    const subjectForCheck = {
      id: newId(),
      personId: resolved.personId ?? newId(),
      legalEntityId: resolved.entity?.id ?? newId(),
      country: resolved.entity?.country ?? input.legalEntity.country,
      kind: input.kind,
    };
    const validated = await validateOpening(ctx, { subject: subjectForCheck, plan, proposed: resolved.proposed, skip, existing: false });
    if (validated.issues.length > 0) return { issues: validated.issues };
    return { action: 'create', subject, step: commandStep(importRelationship, input, created) };
  }
  const ref: RecordRef = { kind: 'employment_relationship', id: existing.id, version: existing.version };
  if (existing.personId !== resolved.personId) return { issues: [issueOf('registration_number', 'number_of_another_person')] };
  if (existing.recordState === 'cancelled') return { issues: [issueOf('registration_number', 'relationship_cancelled')] };
  if (existing.startDate !== input.admission) return { issues: [issueOf('admission_date', 'admission_differs', { stored: existing.startDate })] };
  if (existing.endDate !== null && input.lastDay !== null && existing.endDate !== input.lastDay) return { issues: [issueOf('last_day', 'last_day_differs', { stored: existing.endDate })] };
  const validated = await validateOpening(ctx, {
    subject: { id: existing.id, personId: existing.personId, legalEntityId: existing.legalEntityId, country: resolved.entity!.country, kind: existing.kind },
    plan,
    proposed: resolved.proposed,
    skip: resolved.pending,
    existing: true,
  });
  if (validated.issues.length > 0) return { issues: validated.issues };
  const changes = updateChanges(existing, input, validated);
  if (changes.length === 0 && resolved.pending.size === 0) return { action: 'unchanged', ref, subject };
  if (!(await wasImported(ctx, existing.id))) return { issues: [issueOf('registration_number', 'not_imported_relationship')] };
  return { action: 'update', ref, changes, subject, step: commandStep(updateImportedRelationship, { ...input, relationshipId: existing.id }, { options: { expectedVersion: existing.version } }) };
}

/**
 * The warnings of the rows, for the sheet's validation (a plan carries issues only for a refused
 * row): past retention, values an ended relationship does not keep, a number the kind's series does
 * not store.
 */
async function relationshipWarnings(ctx: OperationContext, rows: readonly StagedRow[], context: SheetContext) {
  const entities = await listLegalEntities(ctx, { includeInactive: true });
  const found: { row: StagedRow; issue: RowIssue }[] = [];
  for (const row of rows) {
    const key = entityKeyOf(row.values);
    if (key === null || key === 'incomplete') continue;
    const input = rowInput(row.values, context);
    const entity = entityOf(entities, key) ?? null;
    const warning = retentionWarning(entity, input, todayOf(ctx));
    if (warning) found.push({ row, issue: warning });
    if (entity && input.admission && relationshipPortFor(entity.country, input.admission).port.numbering[input.kind] === 'none') {
      found.push({ row, issue: issueOf('registration_number', 'number_not_stored', undefined, 'warning') });
    }
    const plan = planOf(input);
    if (!isIssue(plan)) {
      for (const group of plan.dropped) found.push({ row, issue: issueOf(`${group === 'contract_terms' ? 'contract' : group}_since`, 'dropped_for_ended', { group }, 'warning') });
    }
  }
  return found;
}

export const relationshipsSheet: SheetDefinition = {
  code: SHEETS.relationships,
  module: 'people',
  labelKey: `${KEY}.${SHEET}.label`,
  columns: RELATIONSHIP_COLUMNS,
  matchKeys: ['legal_entity_country', 'legal_entity_tax_id', 'registration_number'],
  dependsOn: [SHEETS.legalEntities, SHEETS.establishments, SHEETS.costCentres, SHEETS.units, SHEETS.jobs, SHEETS.externalParties, SHEETS.persons],
  async validate(ctx, rows, context) {
    return relationshipWarnings(ctx, rows, context);
  },
  async plan(ctx, rows, context) {
    const byKey = new Map<string, number>();
    rows.forEach((row, index) => {
      const key = entityKeyOf(row.values);
      if (key !== null && key !== 'incomplete') byKey.set(relationshipKey(key, required(row.values.registration_number)), index);
    });
    let at = 0;
    return planRows(rows, async (row) => {
      const position = { at: at++, byKey };
      return planRelationship(ctx, row, context, position);
    });
  },
  undo(record) {
    return commandStep(revertImportedRelationship, { id: record.id });
  },
};
