/**
 * Pay Structures and their versions. A structure has a currency that never changes, a pay basis,
 * the reference full-time hours (with the monthly divisor the pack proposes and the Organization
 * confirms), the Reference Pay measure, the Step enforcement, the range audiences and a scope
 * (Legal Entities required; Establishments, Work Locations and Relationship Kinds optional). Its
 * published content is a Timeline of immutable versions: publishing writes a Change at `validFrom`
 * (which may be in the future); a Correction supersedes a wrong version for the same interval with
 * a reason. Publishing changes nobody's pay.
 */
import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import { type AuditField, recordAuditEvent } from '../../../kernel/audit';
import { capability, portFor } from '../../../kernel/country';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import { type Id, newId } from '../../../kernel/ids';
import { publish } from '../../../kernel/outbox';
import { CURRENCY_CODES } from '../../../kernel/quantities';
import { getEstablishment, getLegalEntity, getWorkLocation } from '../../../kernel/structure';
import type { LocalDate } from '../../../kernel/time';
import { defineTimeline } from '../../../kernel/timeline';
import { isDecimal, parse } from './domain/decimal';
import { type ContentIssue, compareContents, contentIssues } from './domain/ranges';
import { firstConflict } from './domain/scope';
import { allGrades } from './grades';
import { compensationToday, notFound, payStructureKind, recordCode, refuse, requiredText } from './kinds';
import { payBasisPort, structureVersionPublished } from './ports';
import {
  type PayBasis, type RangeAudience, type ReferenceMeasure, type ScopeKind, type SimulationSnapshot, type StepEnforcement, type StructureContent,
  type StructureScope, PAY_BASES, RANGE_AUDIENCES, REFERENCE_MEASURES, SCOPE_KINDS, STEP_ENFORCEMENTS, compensationPayStructure,
  compensationPayStructureDraft, compensationPayStructureVersion,
} from './schema';

export const structureTimeline = defineTimeline({
  name: 'compensation.pay_structure_version',
  table: compensationPayStructureVersion,
  subject: payStructureKind,
});

export type StructureRow = typeof compensationPayStructure.$inferSelect;

export interface StructureInput {
  readonly code: string;
  readonly name: string;
  /** ISO 4217; fixed when the structure is created and never changed. */
  readonly currency: string;
  readonly basis: PayBasis;
  readonly referenceWeeklyHours: string;
  /** Left out, the pack's proposal for the reference hours (Brazil: 220 for 44). */
  readonly monthlyDivisor?: string | null;
  /** Left out, the pack's number (generic 12). */
  readonly paymentsPerYear?: number | null;
  readonly referenceMeasure?: ReferenceMeasure;
  readonly stepEnforcement?: StepEnforcement;
  readonly scope: StructureScope;
}

export interface StructureView {
  readonly id: Id;
  readonly code: string;
  readonly name: string;
  readonly currency: string;
  readonly basis: PayBasis;
  readonly referenceWeeklyHours: string;
  readonly monthlyDivisor: string | null;
  readonly paymentsPerYear: number;
  readonly referenceMeasure: ReferenceMeasure;
  readonly stepEnforcement: StepEnforcement;
  readonly audiences: readonly RangeAudience[];
  readonly scope: StructureScope;
  readonly retiredOn: LocalDate | null;
  /** The version in force on the date read, and the next one already published, if any. */
  readonly current: { readonly from: LocalDate; readonly to: LocalDate | null; readonly gradeCount: number } | null;
  readonly nextFrom: LocalDate | null;
  readonly openDrafts: number;
  readonly version: number;
}

export interface VersionView {
  readonly id: Id;
  readonly from: LocalDate;
  readonly to: LocalDate | null;
  readonly kind: 'change' | 'correction';
  readonly reason: string | null;
  readonly content: StructureContent;
  readonly simulation: SimulationSnapshot | null;
  readonly recordedAt: string;
  readonly scheduled: boolean;
}

export interface StructureDetail {
  readonly structure: StructureView;
  readonly on: LocalDate;
  /** Grades by id, for labelling ranges. */
  readonly grades: readonly { readonly id: Id; readonly code: string; readonly name: string; readonly sort: number }[];
  readonly versions: readonly VersionView[];
}

export async function findStructure(ctx: OperationContext, id: Id, options: { lock?: boolean } = {}): Promise<StructureRow> {
  const query = ctx.tx.select().from(compensationPayStructure)
    .where(and(eq(compensationPayStructure.organizationId, ctx.organization.id), eq(compensationPayStructure.id, id)));
  const [row] = await (options.lock ? query.for('update') : query);
  if (!row) throw notFound('compensation_pay_structure');
  return row;
}

export async function allStructures(ctx: OperationContext): Promise<StructureRow[]> {
  return ctx.tx.select().from(compensationPayStructure)
    .where(eq(compensationPayStructure.organizationId, ctx.organization.id))
    .orderBy(asc(compensationPayStructure.code));
}

/** The content of each structure in force on a date (structures with none are absent). */
export async function contentsOn(ctx: OperationContext, structureIds: readonly Id[], on: LocalDate): Promise<Map<Id, { versionId: Id; from: LocalDate; to: LocalDate | null; content: StructureContent }>> {
  const readings = await structureTimeline.atMany(ctx, { subjectIds: structureIds, date: on });
  const out = new Map<Id, { versionId: Id; from: LocalDate; to: LocalDate | null; content: StructureContent }>();
  for (const [id, reading] of readings) {
    if (reading.state === 'known') out.set(id, { versionId: reading.id, from: reading.from, to: reading.to, content: reading.value.content });
  }
  return out;
}

function checkScope(scope: StructureScope): StructureScope {
  if (scope.legalEntityIds.length === 0) throw refuse('invalid_input', 'scope_needs_legal_entity', ['scope', 'legalEntityIds']);
  for (const kind of scope.kinds) {
    if (!(SCOPE_KINDS as readonly string[]).includes(kind)) throw refuse('invalid_input', 'scope_kind', ['scope', 'kinds']);
  }
  const unique = (list: readonly string[]) => [...new Set(list)];
  return {
    legalEntityIds: unique(scope.legalEntityIds),
    establishmentIds: unique(scope.establishmentIds),
    workLocationIds: unique(scope.workLocationIds),
    kinds: unique(scope.kinds) as ScopeKind[],
  };
}

/** Every Legal Entity, Establishment and Work Location of a scope exists, and the places belong to its entities. */
async function checkScopeRefs(ctx: OperationContext, scope: StructureScope, currency: string): Promise<{ pack: { id: Id; country: string } }> {
  let first: { id: Id; country: string } | null = null;
  for (const id of scope.legalEntityIds) {
    const entity = await getLegalEntity(ctx, { id: id as Id });
    if (entity.currency !== currency) throw refuse('domain_rule_violated', 'scope_currency', ['scope', 'legalEntityIds'], { entity: entity.displayName, currency: entity.currency });
    first ??= { id: entity.id, country: entity.country };
  }
  for (const id of scope.establishmentIds) {
    const place = await getEstablishment(ctx, { id: id as Id });
    if (!scope.legalEntityIds.includes(place.legalEntityId)) throw refuse('domain_rule_violated', 'scope_establishment_entity', ['scope', 'establishmentIds']);
  }
  for (const id of scope.workLocationIds) {
    const location = await getWorkLocation(ctx, { id: id as Id });
    if (scope.establishmentIds.length > 0 && (location.establishmentId === null || !scope.establishmentIds.includes(location.establishmentId))) {
      throw refuse('domain_rule_violated', 'scope_work_location_establishment', ['scope', 'workLocationIds']);
    }
  }
  return { pack: first! };
}

function positiveDecimal(value: string | null | undefined, field: string): string | null {
  if (value === null || value === undefined || value.trim() === '') return null;
  if (!isDecimal(value) || parse(value) <= 0n) throw refuse('invalid_input', 'amount_positive', [field]);
  return value.trim();
}

async function views(ctx: OperationContext, rows: readonly StructureRow[], on: LocalDate): Promise<StructureView[]> {
  const contents = await contentsOn(ctx, rows.map(row => row.id), on);
  const drafts = await openDraftCounts(ctx);
  const out: StructureView[] = [];
  for (const row of rows) {
    const current = contents.get(row.id) ?? null;
    const history = await structureTimeline.history(ctx, { subjectId: row.id });
    out.push({
      id: row.id,
      code: row.code,
      name: row.name,
      currency: row.currency,
      basis: row.basis,
      referenceWeeklyHours: row.referenceWeeklyHours,
      monthlyDivisor: row.monthlyDivisor,
      paymentsPerYear: row.paymentsPerYear,
      referenceMeasure: row.referenceMeasure,
      stepEnforcement: row.stepEnforcement,
      audiences: row.audiences,
      scope: row.scope,
      retiredOn: row.retiredOn,
      current: current ? { from: current.from, to: current.to, gradeCount: current.content.ranges.length } : null,
      nextFrom: history.rows.map(entry => entry.from).filter(from => from > on).sort()[0] ?? null,
      openDrafts: drafts.get(row.id) ?? 0,
      version: row.version,
    });
  }
  return out;
}

/** How many open drafts each structure has. */
async function openDraftCounts(ctx: OperationContext): Promise<Map<Id, number>> {
  const rows = await ctx.tx.select({ id: compensationPayStructureDraft.structureId, count: sql<number>`count(*)::int` })
    .from(compensationPayStructureDraft)
    .where(and(eq(compensationPayStructureDraft.organizationId, ctx.organization.id), isNull(compensationPayStructureDraft.closedAt)))
    .groupBy(compensationPayStructureDraft.structureId);
  return new Map(rows.map(row => [row.id, row.count]));
}

/** Every Pay Structure with the version in force on a date (today by default). */
export const listStructures = defineQuery('compensation.structures', async (ctx, input: { on?: LocalDate | null; includeRetired?: boolean }): Promise<StructureView[]> => {
  const on = input.on ?? compensationToday(ctx);
  const rows = (await allStructures(ctx)).filter(row => input.includeRetired || row.retiredOn === null || on < row.retiredOn);
  return views(ctx, rows, on);
});

/** One structure on a date with every version of its Timeline. */
export const getStructure = defineQuery('compensation.structure', async (ctx, input: { id: Id; on?: LocalDate | null }): Promise<StructureDetail> => {
  const on = input.on ?? compensationToday(ctx);
  const row = await findStructure(ctx, input.id);
  const [view] = await views(ctx, [row], on);
  const history = await structureTimeline.history(ctx, { subjectId: row.id });
  const today = compensationToday(ctx);
  return {
    structure: view!,
    on,
    grades: (await allGrades(ctx)).map(grade => ({ id: grade.id, code: grade.code, name: grade.name, sort: grade.sort })),
    versions: history.rows.map(entry => ({
      id: entry.id,
      from: entry.from,
      to: entry.to,
      kind: entry.kind,
      reason: entry.reason,
      content: entry.value.content,
      simulation: entry.value.simulation ?? null,
      recordedAt: String(entry.recordedAt),
      scheduled: entry.from > today,
    })),
  };
});

/**
 * Creates a Pay Structure (no `id`) or changes one (`id` and the version last read). The currency
 * never changes; the monthly divisor and payments per year default to the pack's proposal for the
 * first Legal Entity of the scope. Once the structure has versions, a new scope is checked against
 * the other structures with versions as publishing is, so two structures never both apply to
 * someone without one containing the other.
 */
export const saveStructure = defineCommand('compensation.saveStructure', async (ctx, input: StructureInput & { id?: Id; newId?: Id }): Promise<StructureView> => {
  const current = input.id ? await findStructure(ctx, input.id, { lock: true }) : null;
  if (current) ctx.expectVersion(current.version);
  const id = current?.id ?? input.newId ?? newId();
  const code = recordCode(input.code);
  const name = requiredText(input.name, 'name');
  const currency = input.currency.trim().toUpperCase();
  if (!(CURRENCY_CODES as readonly string[]).includes(currency)) throw refuse('invalid_input', 'currency_unknown', ['currency']);
  if (current && current.currency !== currency) throw refuse('domain_rule_violated', 'currency_immutable', ['currency']);
  if (!(PAY_BASES as readonly string[]).includes(input.basis)) throw refuse('invalid_input', 'basis_unknown', ['basis']);
  const referenceWeeklyHours = positiveDecimal(input.referenceWeeklyHours, 'referenceWeeklyHours');
  if (referenceWeeklyHours === null) throw refuse('invalid_input', 'required', ['referenceWeeklyHours']);
  const referenceMeasure = input.referenceMeasure ?? current?.referenceMeasure ?? 'base_only';
  if (!(REFERENCE_MEASURES as readonly string[]).includes(referenceMeasure)) throw refuse('invalid_input', 'measure_unknown', ['referenceMeasure']);
  const stepEnforcement = input.stepEnforcement ?? current?.stepEnforcement ?? 'envelope';
  if (!(STEP_ENFORCEMENTS as readonly string[]).includes(stepEnforcement)) throw refuse('invalid_input', 'step_enforcement_unknown', ['stepEnforcement']);
  const scope = checkScope(input.scope);
  const { pack } = await checkScopeRefs(ctx, scope, currency);
  const today = compensationToday(ctx);
  const packAnswers = capability(pack, payBasisPort, today).level === 'unsupported' ? null : portFor(pack, payBasisPort, today);
  const monthlyDivisor = input.monthlyDivisor === undefined
    ? current?.monthlyDivisor ?? packAnswers?.monthlyDivisor(referenceWeeklyHours, today) ?? null
    : positiveDecimal(input.monthlyDivisor, 'monthlyDivisor');
  if (input.basis === 'hourly' && monthlyDivisor === null) throw refuse('invalid_input', 'divisor_required', ['monthlyDivisor']);
  const paymentsPerYear = input.paymentsPerYear ?? current?.paymentsPerYear ?? packAnswers?.paymentsPerYear(today) ?? 12;
  if (!Number.isSafeInteger(paymentsPerYear) || paymentsPerYear < 1 || paymentsPerYear > 16) throw refuse('invalid_input', 'payments_per_year', ['paymentsPerYear']);
  const all = (await allStructures(ctx)).filter(row => row.id !== id);
  if (all.some(row => row.code === code)) throw refuse('domain_rule_violated', 'duplicate_structure_code', ['code'], { code });
  const others = all.filter(row => row.retiredOn === null);
  const published = await publishedStructures(ctx);
  if (published.has(id)) assertNoConflict(others.filter(row => published.has(row.id)), { id, scope }, ['scope']);
  const values = {
    code, name, basis: input.basis, referenceWeeklyHours, monthlyDivisor, paymentsPerYear, referenceMeasure, stepEnforcement, scope,
  };
  if (!current) {
    await ctx.tx.insert(compensationPayStructure).values({ id, organizationId: ctx.organization.id, currency, ...values });
    await recordAuditEvent(ctx, { action: 'compensation.pay_structure.created', subject: { kind: payStructureKind, id } });
  }
  else {
    const fields: AuditField[] = [];
    for (const [key, column] of [
      ['code', compensationPayStructure.code], ['name', compensationPayStructure.name], ['basis', compensationPayStructure.basis],
      ['referenceWeeklyHours', compensationPayStructure.referenceWeeklyHours], ['monthlyDivisor', compensationPayStructure.monthlyDivisor],
      ['paymentsPerYear', compensationPayStructure.paymentsPerYear], ['referenceMeasure', compensationPayStructure.referenceMeasure],
      ['stepEnforcement', compensationPayStructure.stepEnforcement],
    ] as const) {
      if (current[key] !== values[key]) fields.push({ column, from: current[key], to: values[key] });
    }
    if (JSON.stringify(current.scope) !== JSON.stringify(scope)) fields.push(compensationPayStructure.scope);
    await ctx.tx.update(compensationPayStructure).set({ ...values, version: sql`${compensationPayStructure.version} + 1` }).where(eq(compensationPayStructure.id, id));
    await recordAuditEvent(ctx, { action: 'compensation.pay_structure.changed', subject: { kind: payStructureKind, id }, changes: [{ table: compensationPayStructure, id, fields }] });
  }
  const [view] = await views(ctx, [await findStructure(ctx, id)], today);
  return view!;
});

/**
 * Sets who may see a structure's ranges (ADR 0061). `specialists` is always kept; the others are
 * additive. Every change is audited with the before and after.
 */
export const setRangeAudiences = defineCommand('compensation.setRangeAudiences', async (ctx, input: { id: Id; audiences: readonly RangeAudience[] }): Promise<StructureView> => {
  const row = await findStructure(ctx, input.id, { lock: true });
  ctx.expectVersion(row.version);
  for (const audience of input.audiences) {
    if (!(RANGE_AUDIENCES as readonly string[]).includes(audience)) throw refuse('invalid_input', 'audience_unknown', ['audiences']);
  }
  const audiences = RANGE_AUDIENCES.filter(audience => audience === 'specialists' || input.audiences.includes(audience));
  await ctx.tx.update(compensationPayStructure)
    .set({ audiences, version: sql`${compensationPayStructure.version} + 1` })
    .where(eq(compensationPayStructure.id, row.id));
  await recordAuditEvent(ctx, {
    action: 'compensation.pay_structure.audiences_changed',
    subject: { kind: payStructureKind, id: row.id },
    changes: [{ table: compensationPayStructure, id: row.id, fields: [{ column: compensationPayStructure.audiences, from: row.audiences.join(','), to: audiences.join(',') }] }],
  });
  const [view] = await views(ctx, [await findStructure(ctx, row.id)], compensationToday(ctx));
  return view!;
});

/** Retires a structure from a date: it no longer applies to anyone from then. Its versions stay as history. */
export const retireStructure = defineCommand('compensation.retireStructure', async (ctx, input: { id: Id; on: LocalDate; reason?: string | null }): Promise<StructureView> => {
  const row = await findStructure(ctx, input.id, { lock: true });
  ctx.expectVersion(row.version);
  if (row.retiredOn !== null) throw refuse('domain_rule_violated', 'structure_retired', null);
  await ctx.tx.update(compensationPayStructure)
    .set({ retiredOn: input.on, version: sql`${compensationPayStructure.version} + 1` })
    .where(eq(compensationPayStructure.id, row.id));
  await recordAuditEvent(ctx, {
    action: 'compensation.pay_structure.retired',
    subject: { kind: payStructureKind, id: row.id },
    ...(input.reason ? { reason: input.reason } : {}),
    changes: [{ table: compensationPayStructure, id: row.id, fields: [{ column: compensationPayStructure.retiredOn, from: null, to: input.on }] }],
  });
  const [view] = await views(ctx, [await findStructure(ctx, row.id)], compensationToday(ctx));
  return view!;
});

// ---------------------------------------------------------------------------------------------
// Writing versions (used by `drafts.ts`)

/** Refuses a content with any issue against the grades active on its first day, naming the first. */
export async function checkContent(ctx: OperationContext, content: StructureContent, on: LocalDate): Promise<void> {
  const grades = await allGrades(ctx);
  const active = new Set(grades.filter(grade => grade.activeFrom <= on && (grade.activeUntil === null || on < grade.activeUntil)).map(grade => grade.id as string));
  const issues: ContentIssue[] = contentIssues(content, active);
  const [first] = issues;
  if (first) throw refuse('invalid_input', first.rule, ['content', ...first.path]);
}

/** The structures that have at least one version: only between them can a scope be ambiguous for someone. */
async function publishedStructures(ctx: OperationContext): Promise<Set<Id>> {
  const rows = await ctx.tx.selectDistinct({ id: compensationPayStructureVersion.subjectId }).from(compensationPayStructureVersion)
    .where(and(eq(compensationPayStructureVersion.organizationId, ctx.organization.id), isNull(compensationPayStructureVersion.supersededAt)));
  return new Set(rows.map(row => row.id));
}

/** Refuses a scope that may apply to someone together with another structure's without either containing the other, naming that one. */
function assertNoConflict(others: readonly StructureRow[], subject: { id: Id; scope: StructureScope }, field: readonly string[] | null): void {
  const conflict = firstConflict([...others.map(other => ({ id: other.id, scope: other.scope })), subject]);
  if (!conflict || !conflict.includes(subject.id)) return;
  const other = others.find(item => conflict.includes(item.id));
  throw refuse('domain_rule_violated', 'scope_ambiguous', field, { other: other?.name ?? '' });
}

/**
 * Refuses a publication while the structure's scope is ambiguous with the scope of another
 * structure that has versions: a structure may be set up with any scope, but two that are not
 * comparable never both get content.
 */
export async function checkNoConflict(ctx: OperationContext, row: StructureRow): Promise<void> {
  const published = await publishedStructures(ctx);
  const others = (await allStructures(ctx)).filter(other => other.id !== row.id && other.retiredOn === null && published.has(other.id));
  assertNoConflict(others, { id: row.id, scope: row.scope }, null);
}

/** Writes a published version (a Change from `from`) or a Correction, and tells the outbox. */
export async function writeVersion(ctx: CommandContext, row: StructureRow, input: {
  from: LocalDate;
  content: StructureContent;
  draftId: Id | null;
  simulation: SimulationSnapshot | null;
  correction?: { reason: string; to?: LocalDate | null };
}): Promise<void> {
  const value = { content: input.content, draftId: input.draftId, simulation: input.simulation };
  if (input.correction) {
    await structureTimeline.correct(ctx, { subjectId: row.id, from: input.from, to: input.correction.to ?? null, value, reason: input.correction.reason });
  }
  else {
    await structureTimeline.change(ctx, { subjectId: row.id, from: input.from, value });
  }
  await ctx.tx.update(compensationPayStructure).set({ version: sql`${compensationPayStructure.version} + 1` }).where(eq(compensationPayStructure.id, row.id));
  await publish(ctx, structureVersionPublished, {
    subject: { kind: payStructureKind, id: row.id },
    data: { structureId: row.id, validFrom: input.from, kind: input.correction ? 'correction' : 'change' },
  });
}

/** The version in force before `from`, to compare a new one with. */
export async function previousContent(ctx: OperationContext, structureId: Id, from: LocalDate): Promise<StructureContent | null> {
  const history = await structureTimeline.history(ctx, { subjectId: structureId });
  const before = history.rows.filter(entry => entry.from < from).sort((a, b) => (a.from < b.from ? 1 : -1))[0];
  return before?.value.content ?? null;
}

/** Compares any two versions of structures (or the one in force on two dates). */
export const compareVersions = defineQuery('compensation.compareVersions', async (ctx, input: { structureId: Id; on: LocalDate; withOn: LocalDate }) => {
  const before = (await contentsOn(ctx, [input.structureId], input.withOn)).get(input.structureId)?.content ?? null;
  const after = (await contentsOn(ctx, [input.structureId], input.on)).get(input.structureId)?.content ?? { ranges: [] };
  return { structureId: input.structureId, on: input.on, withOn: input.withOn, deltas: compareContents(before, after) };
});
