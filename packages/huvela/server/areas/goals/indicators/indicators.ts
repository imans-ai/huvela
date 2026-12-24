import { and, asc, eq, gte, lte, sql } from 'drizzle-orm';
import { z } from 'zod';
import { getUnit, unitDescendants } from '../../org';
import { accessContext } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import { Id, defineSubjectKind, subjectKinds } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import { reportWrite } from '../../../kernel/periods';
import { LocalDate, TimeZone, today } from '../../../kernel/time';
import { indicatorReadingStream } from '../closing/streams';
import { GOALS_INDICATORS, GOALS_USE, refuse, requirePermission } from '../cycles/kinds';
import { goalsIndicator, goalsIndicatorMaintainer, goalsIndicatorReading, indicatorCadences, indicatorDirections, indicatorKinds, readingSources } from './schema';

const indicatorKind = defineSubjectKind('goal_indicator');
export function registerIndicators() {
  subjectKinds.register(indicatorKind, 'goals');
}
const decimal = z.string().regex(/^-?\d{1,15}(\.\d{1,6})?$/);
const text = z.string().trim().min(1).max(240);
export const saveInput = z.strictObject({
  id: Id.schema.optional(),
  code: z.string().regex(/^[a-z0-9][a-z0-9_-]{0,79}$/),
  name: text,
  kind: z.enum(indicatorKinds),
  direction: z.enum(indicatorDirections),
  owner: z.discriminatedUnion('kind', [z.strictObject({ kind: z.literal('organization') }), z.strictObject({ kind: z.literal('org_unit'), unitId: Id.schema })]),
  cadence: z.enum(indicatorCadences),
  unitLabel: text.nullish(),
  currency: z.string().regex(/^[A-Z]{3}$/).nullish(),
  attentionLower: decimal.nullish(),
  attentionUpper: decimal.nullish(),
  smallPopulationJustification: text.nullish(),
  maintainerIds: z.array(Id.schema).max(50).optional(),
});
export const recordInput = z.strictObject({
  indicatorId: Id.schema,
  observedOn: z.string().transform((value, ctx) => {
    try {
      return LocalDate.parse(value);
    }
    catch {
      ctx.addIssue({ code: 'custom', message: 'Invalid date' });
      return z.NEVER;
    }
  }),
  value: decimal,
  source: z.strictObject({ kind: z.enum(readingSources), ref: text }),
});
export const correctionInput = z.strictObject({ indicatorId: Id.schema, readingId: Id.schema, value: decimal, reason: text });
type Indicator = typeof goalsIndicator.$inferSelect;
type Reading = typeof goalsIndicatorReading.$inferSelect;

function checked<T>(schema: z.ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input);
  if (!result.success) throw refuse('invalid_input', 'invalid_indicator', result.error.issues[0]?.path.filter(part => typeof part !== 'symbol'));
  return result.data;
}

/** Serializes cycle sealing with Indicator writes so no Reading falls between capture and watch registration. */
export async function lockIndicatorEvidence(ctx: CommandContext) {
  await ctx.tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`goals.indicator:${ctx.organization.id}`}, 0))`);
}

export async function findIndicator(ctx: OperationContext, id: Id) {
  const [row] = await ctx.tx.select().from(goalsIndicator).where(and(eq(goalsIndicator.organizationId, ctx.organization.id), eq(goalsIndicator.id, id)));
  return row;
}

async function requireIndicator(ctx: OperationContext, id: Id) {
  const row = await findIndicator(ctx, id);
  if (!row) throw refuse('invalid_input', 'unknown_indicator', ['indicatorId']);
  return row;
}

async function maintainers(ctx: OperationContext, indicatorId: Id) {
  return (await ctx.tx.select().from(goalsIndicatorMaintainer).where(and(eq(goalsIndicatorMaintainer.organizationId, ctx.organization.id), eq(goalsIndicatorMaintainer.indicatorId, indicatorId))));
}

async function abilities(ctx: OperationContext, unitId: Id | null, indicatorId?: Id) {
  if (ctx.can(GOALS_INDICATORS)) return { edit: true, record: true };
  if (!ctx.can(GOALS_USE)) return { edit: false, record: false };
  const viewer = await accessContext(ctx);
  const head = unitId && await people(ctx).unitHead(ctx, { unitId, on: viewer.today });
  const edit = Boolean(head && viewer.relationshipIds.includes(head));
  const record = edit || Boolean(indicatorId && (await maintainers(ctx, indicatorId)).some(row => viewer.relationshipIds.includes(row.relationshipId)));
  return { edit, record };
}

async function view(ctx: OperationContext, row: Indicator) {
  const can = await abilities(ctx, row.ownerUnitId, row.id);
  const { organizationId: _organizationId, createdAt: _createdAt, smallPopulationJustification, ...indicator } = row;
  return { ...indicator, mayIdentifyIndividuals: smallPopulationJustification !== null, smallPopulationJustification: can.edit ? smallPopulationJustification : null, can };
}

export const saveIndicator = defineCommand('goals.saveIndicator', async (ctx, raw: z.input<typeof saveInput>) => {
  const { id, owner, maintainerIds, ...input } = checked(saveInput, raw);
  const unitId = owner.kind === 'org_unit' ? owner.unitId : null;
  await lockIndicatorEvidence(ctx);
  const prior = id ? await requireIndicator(ctx, id) : null;
  if (!(await abilities(ctx, unitId)).edit || (prior && !(await abilities(ctx, prior.ownerUnitId)).edit)) throw refuse('no_access', 'cannot_manage_indicator');
  if (prior) ctx.expectVersion(prior.version);
  const on = today(ctx.clock, TimeZone.utc);
  const justification = input.smallPopulationJustification ?? null;
  if (unitId) {
    const unit = await getUnit(ctx, { id: unitId, on }).catch(() => null);
    if (!unit?.node) throw refuse('invalid_input', 'unknown_unit', ['owner', 'unitId']);
    const units = new Set(await unitDescendants(ctx, { unitIds: [unitId], on }));
    const active = await people(ctx).relationshipFacts(ctx, { on, predicates: [] });
    let count = 0;
    for (const fact of active) {
      if ((await people(ctx).unitsOf(ctx, { relationshipId: fact.relationshipId, on })).some(unit => units.has(unit))) count += 1;
      if (count >= 5) break;
    }
    if (count < 5 && !justification) throw refuse('invalid_input', 'indicator_small_population', ['smallPopulationJustification']);
  }
  if ((input.kind === 'currency') !== Boolean(input.currency) || (input.kind === 'number' && !input.unitLabel)) throw refuse('invalid_input', 'indicator_unit_required');
  if (input.attentionLower != null && input.attentionUpper != null && Number(input.attentionLower) > Number(input.attentionUpper)) throw refuse('invalid_input', 'indicator_attention_limits');
  if (prior && (prior.kind !== input.kind || prior.currency !== (input.currency ?? null) || prior.unitLabel !== (input.unitLabel ?? null))) throw refuse('domain_rule_violated', 'indicator_measure_fixed');
  const [duplicate] = await ctx.tx.select({ id: goalsIndicator.id }).from(goalsIndicator).where(and(eq(goalsIndicator.organizationId, ctx.organization.id), eq(goalsIndicator.code, input.code)));
  if (duplicate && duplicate.id !== id) throw refuse('invalid_input', 'indicator_code_taken', ['code']);
  const members = [...new Set(maintainerIds ?? [])];
  if (members.length && (await people(ctx).relationshipFacts(ctx, { on, relationshipIds: members })).length !== members.length) throw refuse('invalid_input', 'indicator_maintainer_inactive', ['maintainerIds']);
  const values = { ...input, unitLabel: input.unitLabel ?? null, currency: input.currency ?? null, attentionLower: input.attentionLower ?? null, attentionUpper: input.attentionUpper ?? null, smallPopulationJustification: justification, ownerUnitId: unitId, version: (prior?.version ?? 0) + 1 };
  const [saved] = prior
    ? await ctx.tx.update(goalsIndicator).set(values).where(eq(goalsIndicator.id, prior.id)).returning()
    : await ctx.tx.insert(goalsIndicator).values({ ...values, organizationId: ctx.organization.id }).returning();
  if (!saved) throw new Error('Indicator write returned no row');
  const changes = [{ table: goalsIndicator, id: saved.id, fields: [goalsIndicator.code, goalsIndicator.name, goalsIndicator.version] }];
  const old = maintainerIds ? await maintainers(ctx, saved.id) : [];
  const changesToMaintainers = [];
  for (const row of old.filter(row => !members.includes(row.relationshipId))) {
    await ctx.tx.delete(goalsIndicatorMaintainer).where(eq(goalsIndicatorMaintainer.id, row.id));
    changesToMaintainers.push({ table: goalsIndicatorMaintainer, id: row.id, fields: [goalsIndicatorMaintainer.relationshipId] });
  }
  for (const relationshipId of members.filter(member => !old.some(row => row.relationshipId === member))) {
    const [row] = await ctx.tx.insert(goalsIndicatorMaintainer).values({ organizationId: ctx.organization.id, indicatorId: saved.id, relationshipId }).returning();
    if (row) changesToMaintainers.push({ table: goalsIndicatorMaintainer, id: row.id, fields: [goalsIndicatorMaintainer.relationshipId] });
  }
  await recordAuditEvent(ctx, { action: 'goals.indicator.saved', subject: { kind: indicatorKind, id: saved.id }, changes: [...changes, ...changesToMaintainers] });
  return view(ctx, saved);
});

export async function readingHistory(ctx: OperationContext, indicatorId: Id, from: LocalDate, to: LocalDate) {
  return ctx.tx.select().from(goalsIndicatorReading).where(and(
    eq(goalsIndicatorReading.organizationId, ctx.organization.id), eq(goalsIndicatorReading.indicatorId, indicatorId),
    gte(goalsIndicatorReading.observedOn, from), lte(goalsIndicatorReading.observedOn, to),
  )).orderBy(asc(goalsIndicatorReading.observedOn), asc(goalsIndicatorReading.createdAt), asc(goalsIndicatorReading.id));
}

export function standingReadings(history: readonly Reading[]) {
  const superseded = new Set(history.map(row => row.supersedesId));
  return history.filter(row => !superseded.has(row.id));
}

function readingView({ id, observedOn, value, sourceKind, supersedesId, reason }: Reading) {
  return { id, observedOn, value, sourceKind, supersedesId, reason };
}

async function writeReading(ctx: CommandContext, indicator: Indicator, input: z.output<typeof recordInput>, supersedesId: Id | null, reason: string | null) {
  const [row] = await ctx.tx.insert(goalsIndicatorReading).values({
    organizationId: ctx.organization.id,
    indicatorId: indicator.id,
    observedOn: input.observedOn,
    value: input.value,
    sourceKind: input.source.kind,
    sourceRef: input.source.ref,
    recorder: ctx.actor.kind === 'user' ? ctx.actor.userId : ctx.actor.principalId,
    supersedesId,
    reason,
  }).returning();
  if (!row) throw new Error('Reading write returned no row');
  await reportWrite(ctx, { stream: indicatorReadingStream.name, subjectId: indicator.id, from: row.observedOn, to: LocalDate.addDays(row.observedOn, 1), cause: { kind: 'indicator_reading', id: row.id } });
  await recordAuditEvent(ctx, { action: reason ? 'goals.indicator.reading_corrected' : 'goals.indicator.reading_recorded', subject: { kind: indicatorKind, id: indicator.id }, ...(reason ? { reason } : {}), changes: [{ table: goalsIndicatorReading, id: row.id, fields: [goalsIndicatorReading.value, goalsIndicatorReading.supersedesId] }] });
  return readingView(row);
}

async function forReading(ctx: CommandContext, id: Id) {
  await lockIndicatorEvidence(ctx);
  const indicator = await requireIndicator(ctx, id);
  if (!(await abilities(ctx, indicator.ownerUnitId, id)).record) throw refuse('no_access', 'cannot_record_indicator');
  ctx.expectVersion(indicator.version);
  return indicator;
}

export const recordIndicatorReading = defineCommand('goals.recordIndicatorReading', async (ctx, raw: z.input<typeof recordInput>) => {
  const input = checked(recordInput, raw);
  const indicator = await forReading(ctx, input.indicatorId);
  if (LocalDate.isAfter(input.observedOn, today(ctx.clock, TimeZone.utc))) throw refuse('invalid_input', 'future_indicator_reading', ['observedOn']);
  const current = standingReadings(await readingHistory(ctx, indicator.id, input.observedOn, input.observedOn)).find(row => row.sourceKind === input.source.kind && row.sourceRef === input.source.ref);
  if (current) throw refuse('domain_rule_violated', 'indicator_reading_exists');
  return writeReading(ctx, indicator, input, null, null);
});

export const correctIndicatorReading = defineCommand('goals.correctIndicatorReading', async (ctx, raw: z.input<typeof correctionInput>) => {
  const input = checked(correctionInput, raw);
  const indicator = await forReading(ctx, input.indicatorId);
  const [previous] = await ctx.tx.select().from(goalsIndicatorReading).where(and(eq(goalsIndicatorReading.organizationId, ctx.organization.id), eq(goalsIndicatorReading.indicatorId, indicator.id), eq(goalsIndicatorReading.id, input.readingId)));
  if (!previous || !standingReadings(await readingHistory(ctx, indicator.id, previous.observedOn, previous.observedOn)).some(row => row.id === previous.id)) throw refuse('domain_rule_violated', 'indicator_reading_not_current');
  return writeReading(ctx, indicator, { indicatorId: indicator.id, observedOn: previous.observedOn, value: input.value, source: { kind: previous.sourceKind, ref: previous.sourceRef } }, previous.id, input.reason);
});

export const listIndicators = defineQuery('goals.listIndicators', async (ctx, _input: Record<string, never>) => {
  requirePermission(ctx, GOALS_USE);
  const rows = await ctx.tx.select().from(goalsIndicator).where(eq(goalsIndicator.organizationId, ctx.organization.id)).orderBy(asc(goalsIndicator.name), asc(goalsIndicator.id));
  return Promise.all(rows.map(row => view(ctx, row)));
});

export const indicatorSeries = defineQuery('goals.indicatorSeries', async (ctx, input: { indicatorId: Id; from: LocalDate; to: LocalDate }) => {
  requirePermission(ctx, GOALS_USE);
  if (LocalDate.isAfter(input.from, input.to)) throw refuse('invalid_input', 'indicator_window');
  const indicator = await requireIndicator(ctx, input.indicatorId);
  const history = await readingHistory(ctx, indicator.id, input.from, input.to);
  return { indicator: await view(ctx, indicator), readings: standingReadings(history).map(readingView), history: history.map(readingView) };
});
