/**
 * Drafts of a Pay Structure: named scenarios off the Timeline, several per structure, each with
 * Expected Version. Tools on a draft: uplift by a percentage with per-grade overrides and a
 * rounding rule; derive from another structure's version by a factor (explicit values, never a live
 * differential); compare with the version in force; the impact simulation against the workforce on
 * a date, stored with the publication as its input snapshot. Publishing writes the version at the
 * draft's `validFrom` and closes the draft; it changes nobody's pay.
 */
import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import { recordAuditEvent } from '../../../kernel/audit';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import { type Id, newId } from '../../../kernel/ids';
import type { LocalDate } from '../../../kernel/time';
import { isDecimal, parse } from './domain/decimal';
import { type DraftRounding, type GradeDelta, compareContents, derive, uplift } from './domain/ranges';
import { compensationToday, notFound, optionalText, payStructureDraftKind, refuse, requiredText } from './kinds';
import { simulateImpact } from './simulation';
import { type SimulationSnapshot, type StructureContent, compensationPayStructureDraft } from './schema';
import {
  checkContent, checkNoConflict, contentsOn, findStructure, previousContent, structureTimeline, writeVersion,
} from './structures';

type DraftRow = typeof compensationPayStructureDraft.$inferSelect;

export interface DraftView {
  readonly id: Id;
  readonly structureId: Id;
  readonly structureName: string;
  readonly currency: string;
  readonly name: string;
  readonly validFrom: LocalDate;
  readonly content: StructureContent;
  readonly origin: Readonly<Record<string, unknown>> | null;
  readonly simulation: SimulationSnapshot | null;
  readonly closedAs: 'published' | 'discarded' | null;
  /** Against the version in force the day before `validFrom`. */
  readonly comparison: readonly GradeDelta[];
  readonly version: number;
}

async function findDraft(ctx: OperationContext, id: Id, options: { lock?: boolean } = {}): Promise<DraftRow> {
  const query = ctx.tx.select().from(compensationPayStructureDraft)
    .where(and(eq(compensationPayStructureDraft.organizationId, ctx.organization.id), eq(compensationPayStructureDraft.id, id)));
  const [row] = await (options.lock ? query.for('update') : query);
  if (!row) throw notFound('compensation_pay_structure_draft');
  return row;
}

async function openDraft(ctx: CommandContext, id: Id): Promise<DraftRow> {
  const row = await findDraft(ctx, id, { lock: true });
  ctx.expectVersion(row.version);
  if (row.closedAt !== null) throw refuse('domain_rule_violated', 'draft_closed', null);
  return row;
}

async function viewOf(ctx: OperationContext, row: DraftRow): Promise<DraftView> {
  const structure = await findStructure(ctx, row.structureId);
  return {
    id: row.id,
    structureId: row.structureId,
    structureName: structure.name,
    currency: structure.currency,
    name: row.name,
    validFrom: row.validFrom,
    content: row.content,
    origin: row.origin ?? null,
    simulation: row.simulation ?? null,
    closedAs: row.closedAs ?? null,
    comparison: compareContents(await previousContent(ctx, row.structureId, row.validFrom), row.content),
    version: row.version,
  };
}

async function update(ctx: CommandContext, row: DraftRow, values: Partial<Pick<DraftRow, 'name' | 'validFrom' | 'content' | 'origin' | 'simulation'>>, action: string): Promise<DraftView> {
  await ctx.tx.update(compensationPayStructureDraft)
    .set({ ...values, version: sql`${compensationPayStructureDraft.version} + 1` })
    .where(eq(compensationPayStructureDraft.id, row.id));
  await recordAuditEvent(ctx, {
    action,
    subject: { kind: payStructureDraftKind, id: row.id },
    changes: [{ table: compensationPayStructureDraft, id: row.id, fields: Object.keys(values).map(key => compensationPayStructureDraft[key as keyof typeof values]) }],
  });
  return viewOf(ctx, await findDraft(ctx, row.id));
}

function checkRounding(rounding: DraftRounding): DraftRounding {
  if (!Number.isSafeInteger(rounding.places) || rounding.places < 0 || rounding.places > 4) throw refuse('invalid_input', 'rounding_places', ['rounding', 'places']);
  if (rounding.multiple && (!isDecimal(rounding.multiple) || parse(rounding.multiple) <= 0n)) throw refuse('invalid_input', 'rounding_multiple', ['rounding', 'multiple']);
  return { places: rounding.places, multiple: rounding.multiple ?? null };
}

// ---------------------------------------------------------------------------------------------
// Queries

/** The drafts of a structure (open first), or of every structure. */
export const listDrafts = defineQuery('compensation.structureDrafts', async (ctx, input: { structureId?: Id | null; includeClosed?: boolean }): Promise<DraftView[]> => {
  const rows = await ctx.tx.select().from(compensationPayStructureDraft).where(and(
    eq(compensationPayStructureDraft.organizationId, ctx.organization.id),
    input.structureId ? eq(compensationPayStructureDraft.structureId, input.structureId) : undefined,
    input.includeClosed ? undefined : isNull(compensationPayStructureDraft.closedAt),
  )).orderBy(asc(compensationPayStructureDraft.validFrom));
  const out: DraftView[] = [];
  for (const row of rows) out.push(await viewOf(ctx, row));
  return out;
});

export const getDraft = defineQuery('compensation.structureDraft', async (ctx, input: { id: Id }): Promise<DraftView> => viewOf(ctx, await findDraft(ctx, input.id)));

// ---------------------------------------------------------------------------------------------
// Commands

export interface DraftInput {
  readonly structureId: Id;
  readonly name: string;
  readonly validFrom: LocalDate;
  /** Left out on a new draft, the content of the version in force on `validFrom` (empty when none). */
  readonly content?: StructureContent | null;
}

/**
 * Creates a draft (no `id`) or saves one (`id` and the version last read). The content is checked
 * for shape when saved and for every rule when published, so a draft may be incomplete.
 */
export const saveStructureDraft = defineCommand('compensation.saveStructureDraft', async (ctx, input: DraftInput & { id?: Id; newId?: Id }): Promise<DraftView> => {
  const name = requiredText(input.name, 'name');
  if (input.id) {
    const row = await openDraft(ctx, input.id);
    if (row.structureId !== input.structureId) throw refuse('invalid_input', 'draft_structure', ['structureId']);
    return update(ctx, row, { name, validFrom: input.validFrom, ...(input.content ? { content: input.content } : {}) }, 'compensation.pay_structure_draft.changed');
  }
  const structure = await findStructure(ctx, input.structureId);
  const content = input.content ?? (await contentsOn(ctx, [structure.id], input.validFrom)).get(structure.id)?.content ?? { ranges: [] };
  const id = input.newId ?? newId();
  await ctx.tx.insert(compensationPayStructureDraft).values({
    id,
    organizationId: ctx.organization.id,
    structureId: structure.id,
    name,
    validFrom: input.validFrom,
    content,
    origin: { kind: 'copy' },
  });
  await recordAuditEvent(ctx, { action: 'compensation.pay_structure_draft.created', subject: { kind: payStructureDraftKind, id } });
  return viewOf(ctx, await findDraft(ctx, id));
});

/** Raises every range of a draft by a percentage, with per-grade overrides, rounding once at the end. */
export const upliftDraft = defineCommand('compensation.upliftDraft', async (ctx, input: { id: Id; percent: string; overrides?: Readonly<Record<string, string>>; rounding: DraftRounding }): Promise<DraftView> => {
  const row = await openDraft(ctx, input.id);
  if (!isDecimal(input.percent)) throw refuse('invalid_input', 'percent_format', ['percent']);
  for (const [gradeId, percent] of Object.entries(input.overrides ?? {})) {
    if (!isDecimal(percent)) throw refuse('invalid_input', 'percent_format', ['overrides', gradeId]);
  }
  const rounding = checkRounding(input.rounding);
  const content = uplift(row.content, { percent: input.percent, overrides: input.overrides ?? {}, rounding });
  return update(ctx, row, {
    content,
    origin: { kind: 'uplift', percent: input.percent, overrides: input.overrides ?? {}, rounding },
    simulation: null,
  }, 'compensation.pay_structure_draft.uplifted');
});

/**
 * Creates a draft of `structureId` whose values are another structure's version on `sourceOn`
 * multiplied by `factor` (BR-MAO = BR-SP × 0.88): the values are materialised, so a later change to
 * the source never moves this one. The two structures must share the currency.
 */
export const deriveDraft = defineCommand('compensation.deriveDraft', async (ctx, input: {
  structureId: Id;
  sourceStructureId: Id;
  sourceOn: LocalDate;
  factor: string;
  rounding: DraftRounding;
  name: string;
  validFrom: LocalDate;
  newId?: Id;
}): Promise<DraftView> => {
  const target = await findStructure(ctx, input.structureId);
  const source = await findStructure(ctx, input.sourceStructureId);
  if (source.currency !== target.currency) throw refuse('domain_rule_violated', 'derive_currency', ['sourceStructureId']);
  if (!isDecimal(input.factor) || parse(input.factor) <= 0n) throw refuse('invalid_input', 'factor_format', ['factor']);
  const sourceContent = (await contentsOn(ctx, [source.id], input.sourceOn)).get(source.id)?.content;
  if (!sourceContent) throw refuse('domain_rule_violated', 'source_has_no_version', ['sourceOn'], { on: input.sourceOn });
  const rounding = checkRounding(input.rounding);
  const id = input.newId ?? newId();
  await ctx.tx.insert(compensationPayStructureDraft).values({
    id,
    organizationId: ctx.organization.id,
    structureId: target.id,
    name: requiredText(input.name, 'name'),
    validFrom: input.validFrom,
    content: derive(sourceContent, { factor: input.factor, rounding }),
    origin: { kind: 'derived', sourceStructureId: source.id, sourceOn: input.sourceOn, factor: input.factor, rounding },
  });
  await recordAuditEvent(ctx, { action: 'compensation.pay_structure_draft.derived', subject: { kind: payStructureDraftKind, id } });
  return viewOf(ctx, await findDraft(ctx, id));
});

/** Runs the impact simulation of a draft against the workforce on a date and keeps it on the draft. */
export const simulateDraft = defineCommand('compensation.simulateDraft', async (ctx, input: { id: Id; on?: LocalDate | null }): Promise<DraftView> => {
  const row = await openDraft(ctx, input.id);
  const structure = await findStructure(ctx, row.structureId);
  const simulation = await simulateImpact(ctx, { structure, content: row.content, on: input.on ?? row.validFrom });
  return update(ctx, row, { simulation }, 'compensation.pay_structure_draft.simulated');
});

/** Closes a draft without publishing it; it stays as history. */
export const discardDraft = defineCommand('compensation.discardDraft', async (ctx, input: { id: Id; reason?: string | null }): Promise<DraftView> => {
  const row = await openDraft(ctx, input.id);
  await ctx.tx.update(compensationPayStructureDraft)
    .set({ closedAt: ctx.clock.now(), closedAs: 'discarded', version: sql`${compensationPayStructureDraft.version} + 1` })
    .where(eq(compensationPayStructureDraft.id, row.id));
  const reason = optionalText(input.reason);
  await recordAuditEvent(ctx, { action: 'compensation.pay_structure_draft.discarded', subject: { kind: payStructureDraftKind, id: row.id }, ...(reason ? { reason } : {}) });
  return viewOf(ctx, await findDraft(ctx, row.id));
});

/**
 * Publishes a draft as the structure's version from the draft's `validFrom`: the content is checked
 * against every rule and the grades active then, the structure's scope must not be ambiguous with
 * another's, and the impact simulation on that date is stored with the version. The draft is
 * closed. Needs `huvela.pay_structures.publish` (the route checks it).
 */
export const publishStructureVersion = defineCommand('compensation.publishStructureVersion', async (ctx, input: { id: Id }): Promise<DraftView> => {
  const row = await openDraft(ctx, input.id);
  const structure = await findStructure(ctx, row.structureId, { lock: true });
  if (structure.retiredOn !== null && row.validFrom >= structure.retiredOn) throw refuse('domain_rule_violated', 'structure_retired', ['validFrom']);
  await checkContent(ctx, row.content, row.validFrom);
  await checkNoConflict(ctx, structure);
  const simulation = await simulateImpact(ctx, { structure, content: row.content, on: row.validFrom });
  await writeVersion(ctx, structure, { from: row.validFrom, content: row.content, draftId: row.id, simulation });
  await ctx.tx.update(compensationPayStructureDraft)
    .set({ closedAt: ctx.clock.now(), closedAs: 'published', simulation, version: sql`${compensationPayStructureDraft.version} + 1` })
    .where(eq(compensationPayStructureDraft.id, row.id));
  await recordAuditEvent(ctx, { action: 'compensation.pay_structure_draft.published', subject: { kind: payStructureDraftKind, id: row.id } });
  return viewOf(ctx, await findDraft(ctx, row.id));
});

/**
 * Corrects the version in force from `from` (a wrong value was recorded): the corrected content
 * supersedes it for the same interval, with a reason; every decision that pinned the old version
 * keeps pointing at it.
 */
export const correctStructureVersion = defineCommand('compensation.correctStructureVersion', async (ctx, input: { id: Id; from: LocalDate; content: StructureContent; reason: string }) => {
  const structure = await findStructure(ctx, input.id, { lock: true });
  ctx.expectVersion(structure.version);
  const reason = requiredText(input.reason, 'reason');
  const reading = await structureTimeline.at(ctx, { subjectId: structure.id, date: input.from });
  if (reading.state !== 'known' || reading.from !== input.from) throw refuse('domain_rule_violated', 'no_version_from', ['from'], { on: input.from });
  await checkContent(ctx, input.content, input.from);
  await writeVersion(ctx, structure, {
    from: input.from,
    content: input.content,
    draftId: null,
    simulation: reading.value.simulation ?? null,
    correction: { reason, to: reading.to },
  });
  return { structureId: structure.id, from: input.from, today: compensationToday(ctx) };
});
