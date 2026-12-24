/**
 * Processor Engagements and Processor Codes: Organization settings about a Legal Entity, not about
 * a person. Routes check `huvela.payroll.configure` to change and `huvela.payroll.view` to read;
 * commands record audit events about the engagement.
 *
 * A Legal Entity has at most one engagement in force on a date for a Run Kind; the run copies the
 * one in force when it opens. Processor Codes are keyed by engagement, so a change of accountant
 * keeps the earlier office's codes.
 */
import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import { recordAuditEvent } from '../../../kernel/audit';
import { type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import { type Id, newId } from '../../../kernel/ids';
import { getLegalEntity } from '../../../kernel/structure';
import { LocalDate } from '../../../kernel/time';
import { notFound, refuse } from '../runs/errors';
import { payrollEngagementKind } from '../runs/kinds';
import type { EngagementSnapshot } from '../runs/schema';
import { type EngagementKind, payrollEngagement, payrollProcessorCode } from './schema';

type EngagementRow = typeof payrollEngagement.$inferSelect;

export interface EngagementView {
  readonly id: Id;
  readonly legalEntityId: Id;
  readonly kind: EngagementKind;
  readonly processorName: string;
  readonly runKinds: readonly string[] | null;
  readonly validFrom: LocalDate;
  readonly validUntil: LocalDate | null;
  readonly note: string | null;
  readonly codes: number;
  readonly version: number;
}

const covers = (row: EngagementRow, date: LocalDate, runKind: string | null) => LocalDate.compare(row.validFrom, date) <= 0
  && (row.validUntil === null || LocalDate.compare(date, row.validUntil) <= 0)
  && (runKind === null || row.runKinds === null || row.runKinds.includes(runKind));

async function findEngagement(ctx: OperationContext, id: Id): Promise<EngagementRow> {
  const [row] = await ctx.tx.select().from(payrollEngagement)
    .where(and(eq(payrollEngagement.organizationId, ctx.organization.id), eq(payrollEngagement.id, id)))
    .limit(1);
  if (!row) throw notFound('payroll_engagement');
  return row;
}

/** The engagements of the Organization or of one Legal Entity, newest first, with their code counts. */
export const engagements = defineQuery('payroll.engagements', async (ctx, input: { legalEntityId?: Id | null }): Promise<readonly EngagementView[]> => {
  const rows = await ctx.tx.select().from(payrollEngagement)
    .where(and(eq(payrollEngagement.organizationId, ctx.organization.id), ...(input.legalEntityId ? [eq(payrollEngagement.legalEntityId, input.legalEntityId)] : [])))
    .orderBy(asc(payrollEngagement.legalEntityId), desc(payrollEngagement.validFrom));
  const codes = rows.length === 0
    ? []
    : await ctx.tx.select({ engagementId: payrollProcessorCode.engagementId }).from(payrollProcessorCode)
        .where(and(eq(payrollProcessorCode.organizationId, ctx.organization.id), inArray(payrollProcessorCode.engagementId, rows.map(row => row.id))));
  return rows.map(row => ({
    id: row.id,
    legalEntityId: row.legalEntityId,
    kind: row.kind,
    processorName: row.processorName,
    runKinds: row.runKinds,
    validFrom: row.validFrom,
    validUntil: row.validUntil,
    note: row.note,
    codes: codes.filter(code => code.engagementId === row.id).length,
    version: row.version,
  }));
});

/** The engagement in force for a Legal Entity, a date and a Run Kind, as a run copies it; `none` when nobody is engaged. */
export async function engagementFor(ctx: OperationContext, input: { legalEntityId: Id; date: LocalDate; runKind: string }): Promise<EngagementSnapshot> {
  const rows = await ctx.tx.select().from(payrollEngagement)
    .where(and(eq(payrollEngagement.organizationId, ctx.organization.id), eq(payrollEngagement.legalEntityId, input.legalEntityId)))
    .orderBy(desc(payrollEngagement.validFrom));
  const found = rows.find(row => covers(row, input.date, input.runKind));
  return found ? { engagementId: found.id, kind: found.kind, processorName: found.processorName } : { engagementId: null, kind: 'none', processorName: null };
}

export interface SaveEngagementInput {
  readonly id?: Id | null;
  readonly legalEntityId: Id;
  readonly kind: EngagementKind;
  readonly processorName: string;
  readonly runKinds?: readonly string[] | null;
  readonly validFrom: LocalDate;
  readonly validUntil?: LocalDate | null;
  readonly note?: string | null;
}

/**
 * Creates or changes a Processor Engagement (send the version for a change). `pack_engine` is
 * refused: an engine is admitted only through shadow mode and a recorded parallel run, behind
 * `huvela.payroll.switch_engine`, none of which exists yet. Two engagements of a Legal Entity may
 * not overlap for a Run Kind.
 */
export const saveEngagement = defineCommand('payroll.saveEngagement', async (ctx, input: SaveEngagementInput): Promise<EngagementView> => {
  const entity = await getLegalEntity(ctx, { id: input.legalEntityId });
  if (input.kind === 'pack_engine') throw refuse('unsupported', 'pack_engine_unavailable', ['kind']);
  const name = input.processorName.trim();
  if (name.length === 0 || name.length > 160) throw refuse('invalid_input', 'processor_name', ['processorName']);
  const validFrom = LocalDate.parse(input.validFrom);
  const validUntil = input.validUntil ? LocalDate.parse(input.validUntil) : null;
  if (validUntil && LocalDate.compare(validUntil, validFrom) < 0) throw refuse('invalid_input', 'valid_until', ['validUntil']);
  const runKinds = input.runKinds && input.runKinds.length > 0 ? [...new Set(input.runKinds)] : null;
  const others = (await ctx.tx.select().from(payrollEngagement)
    .where(and(eq(payrollEngagement.organizationId, ctx.organization.id), eq(payrollEngagement.legalEntityId, entity.id))))
    .filter(row => row.id !== input.id);
  const overlaps = others.some(row => LocalDate.compare(row.validFrom, validUntil ?? '9999-12-31' as LocalDate) <= 0
    && (row.validUntil === null || LocalDate.compare(validFrom, row.validUntil) <= 0)
    && (row.runKinds === null || runKinds === null || row.runKinds.some(kind => runKinds.includes(kind))));
  if (overlaps) throw refuse('domain_rule_violated', 'engagement_overlap', ['validFrom']);
  const values = { kind: input.kind, processorName: name, runKinds, validFrom, validUntil, note: input.note?.trim() || null };
  let row: EngagementRow;
  if (input.id) {
    const current = await findEngagement(ctx, input.id);
    ctx.expectVersion(current.version);
    if (current.legalEntityId !== entity.id) throw refuse('domain_rule_violated', 'engagement_legal_entity', ['legalEntityId']);
    const [updated] = await ctx.tx.update(payrollEngagement)
      .set({ ...values, version: current.version + 1, updatedAt: ctx.clock.now() })
      .where(and(eq(payrollEngagement.organizationId, ctx.organization.id), eq(payrollEngagement.id, current.id)))
      .returning();
    row = updated!;
  }
  else {
    const [created] = await ctx.tx.insert(payrollEngagement).values({ id: newId(), organizationId: ctx.organization.id, legalEntityId: entity.id, ...values }).returning();
    row = created!;
  }
  await recordAuditEvent(ctx, {
    action: input.id ? 'payroll.payroll_engagement.changed' : 'payroll.payroll_engagement.created',
    subject: { kind: payrollEngagementKind, id: row.id, legalEntityId: row.legalEntityId },
    changes: [{ table: payrollEngagement, id: row.id, fields: [payrollEngagement.kind, payrollEngagement.processorName, payrollEngagement.runKinds, payrollEngagement.validFrom, payrollEngagement.validUntil] }],
  });
  const [view] = (await engagements(ctx, { legalEntityId: row.legalEntityId })).filter(item => item.id === row.id);
  return view!;
});

export interface ProcessorCodeView {
  readonly id: Id;
  readonly engagementId: Id;
  readonly elementId: Id;
  readonly code: string;
  readonly validFrom: LocalDate;
  readonly validUntil: LocalDate | null;
}

/** The Processor Codes of an engagement. */
export const processorCodes = defineQuery('payroll.processorCodes', async (ctx, input: { engagementId: Id }): Promise<readonly ProcessorCodeView[]> => {
  await findEngagement(ctx, input.engagementId);
  const rows = await ctx.tx.select().from(payrollProcessorCode)
    .where(and(eq(payrollProcessorCode.organizationId, ctx.organization.id), eq(payrollProcessorCode.engagementId, input.engagementId)))
    .orderBy(asc(payrollProcessorCode.elementId), desc(payrollProcessorCode.validFrom));
  return rows.map(row => ({ id: row.id, engagementId: row.engagementId, elementId: row.elementId, code: row.code, validFrom: row.validFrom, validUntil: row.validUntil }));
});

/** The code of each element under an engagement on a date (for findings and the package). */
export async function codesOn(ctx: OperationContext, input: { engagementId: Id | null; date: LocalDate }): Promise<ReadonlyMap<Id, string>> {
  if (!input.engagementId) return new Map();
  const rows = await ctx.tx.select().from(payrollProcessorCode)
    .where(and(eq(payrollProcessorCode.organizationId, ctx.organization.id), eq(payrollProcessorCode.engagementId, input.engagementId)))
    .orderBy(asc(payrollProcessorCode.validFrom));
  const out = new Map<Id, string>();
  for (const row of rows) {
    if (LocalDate.compare(row.validFrom, input.date) > 0) continue;
    if (row.validUntil !== null && LocalDate.compare(row.validUntil, input.date) < 0) continue;
    out.set(row.elementId, row.code);
  }
  return out;
}

/**
 * Sets the Processor Codes of an engagement from a date, in bulk: one row per element; an element
 * whose code is left empty ends its code the day before. Codes in force before `validFrom` are
 * ended, never rewritten.
 */
export const saveProcessorCodes = defineCommand('payroll.saveProcessorCodes', async (ctx, input: { engagementId: Id; validFrom: LocalDate; codes: readonly { elementId: Id; code: string | null }[] }): Promise<readonly ProcessorCodeView[]> => {
  const engagement = await findEngagement(ctx, input.engagementId);
  const validFrom = LocalDate.parse(input.validFrom);
  const dayBefore = LocalDate.addDays(validFrom, -1);
  const current = await ctx.tx.select().from(payrollProcessorCode)
    .where(and(eq(payrollProcessorCode.organizationId, ctx.organization.id), eq(payrollProcessorCode.engagementId, engagement.id)));
  const written: Id[] = [];
  for (const item of input.codes) {
    const code = item.code?.trim() ?? '';
    if (code.length > 30) throw refuse('invalid_input', 'processor_code', ['codes']);
    for (const row of current.filter(other => other.elementId === item.elementId && (other.validUntil === null || LocalDate.compare(other.validUntil, validFrom) >= 0))) {
      if (LocalDate.compare(row.validFrom, validFrom) >= 0) {
        await ctx.tx.delete(payrollProcessorCode).where(and(eq(payrollProcessorCode.organizationId, ctx.organization.id), eq(payrollProcessorCode.id, row.id)));
      }
      else {
        await ctx.tx.update(payrollProcessorCode).set({ validUntil: dayBefore }).where(and(eq(payrollProcessorCode.organizationId, ctx.organization.id), eq(payrollProcessorCode.id, row.id)));
        written.push(row.id);
      }
    }
    if (code.length > 0) {
      const id = newId();
      await ctx.tx.insert(payrollProcessorCode).values({ id, organizationId: ctx.organization.id, engagementId: engagement.id, elementId: item.elementId, code, validFrom });
      written.push(id);
    }
  }
  await recordAuditEvent(ctx, {
    action: 'payroll.processor_codes.saved',
    subject: { kind: payrollEngagementKind, id: engagement.id, legalEntityId: engagement.legalEntityId },
    reason: `codes from ${validFrom}`,
    changes: written.map(id => ({ table: payrollProcessorCode, id, fields: [payrollProcessorCode.code, payrollProcessorCode.validFrom, payrollProcessorCode.validUntil] })),
  });
  return processorCodes(ctx, { engagementId: engagement.id });
});
