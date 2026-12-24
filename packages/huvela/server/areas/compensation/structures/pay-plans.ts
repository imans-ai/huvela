/**
 * Pay Plans: the record of a job-and-salary plan an Organization adopted, by internal rule or by a
 * Collective Agreement clause, with the structures it covers, its promotion criteria, the
 * regulation as a Document and whether employees may read it. It is evidence and is shown as such;
 * it never suppresses the equity analysis and never shields a difference in pay (see "Needs
 * specialist validation" in the session log).
 */
import { and, asc, eq, sql } from 'drizzle-orm';
import { recordAuditEvent } from '../../../kernel/audit';
import { getDocument } from '../../../kernel/documents';
import { type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import { type Id, newId } from '../../../kernel/ids';
import type { LocalDate } from '../../../kernel/time';
import { notFound, optionalText, payPlanKind, refuse, requiredText } from './kinds';
import {
  type PlanInstrument, type PromotionCriteria, PLAN_INSTRUMENTS, PROMOTION_CRITERIA, compensationPayPlan,
} from './schema';
import { allStructures } from './structures';

type PlanRow = typeof compensationPayPlan.$inferSelect;

export interface PayPlanInput {
  readonly name: string;
  readonly instrument: PlanInstrument;
  /** The clause of a Collective Agreement (a `rules` record), when the instrument is one. */
  readonly agreementClauseId?: Id | null;
  readonly adoptedOn: LocalDate;
  readonly promotionCriteria: PromotionCriteria;
  readonly documentId?: Id | null;
  readonly visibleToEmployees?: boolean;
  readonly structureIds: readonly Id[];
  readonly note?: string | null;
}

export interface PayPlanView {
  readonly id: Id;
  readonly name: string;
  readonly instrument: PlanInstrument;
  readonly agreementClauseId: Id | null;
  readonly adoptedOn: LocalDate;
  readonly promotionCriteria: PromotionCriteria;
  readonly documentId: Id | null;
  readonly visibleToEmployees: boolean;
  readonly structures: readonly { readonly id: Id; readonly code: string; readonly name: string }[];
  readonly note: string | null;
  readonly version: number;
}

async function findPlan(ctx: OperationContext, id: Id, options: { lock?: boolean } = {}): Promise<PlanRow> {
  const query = ctx.tx.select().from(compensationPayPlan).where(and(eq(compensationPayPlan.organizationId, ctx.organization.id), eq(compensationPayPlan.id, id)));
  const [row] = await (options.lock ? query.for('update') : query);
  if (!row) throw notFound('compensation_pay_plan');
  return row;
}

async function views(ctx: OperationContext, rows: readonly PlanRow[]): Promise<PayPlanView[]> {
  const structures = new Map((await allStructures(ctx)).map(row => [row.id as string, row]));
  return rows.map(row => ({
    id: row.id,
    name: row.name,
    instrument: row.instrument,
    agreementClauseId: row.agreementClauseId,
    adoptedOn: row.adoptedOn,
    promotionCriteria: row.promotionCriteria,
    documentId: row.documentId,
    visibleToEmployees: row.visibleToEmployees,
    structures: row.structureIds.flatMap((id) => {
      const found = structures.get(id);
      return found ? [{ id: found.id, code: found.code, name: found.name }] : [];
    }),
    note: row.note,
    version: row.version,
  }));
}

/** Every Pay Plan, newest adoption first. `visibleOnly` keeps those employees may read. */
export const listPayPlans = defineQuery('compensation.payPlans', async (ctx, input: { visibleOnly?: boolean }): Promise<PayPlanView[]> => {
  const rows = await ctx.tx.select().from(compensationPayPlan)
    .where(and(eq(compensationPayPlan.organizationId, ctx.organization.id), input.visibleOnly ? eq(compensationPayPlan.visibleToEmployees, true) : undefined))
    .orderBy(asc(compensationPayPlan.adoptedOn));
  return (await views(ctx, rows)).reverse();
});

/** Creates a Pay Plan record (no `id`) or changes one (`id` and the version last read). */
export const savePayPlan = defineCommand('compensation.savePayPlan', async (ctx, input: PayPlanInput & { id?: Id; newId?: Id }): Promise<PayPlanView> => {
  const current = input.id ? await findPlan(ctx, input.id, { lock: true }) : null;
  if (current) ctx.expectVersion(current.version);
  if (!(PLAN_INSTRUMENTS as readonly string[]).includes(input.instrument)) throw refuse('invalid_input', 'instrument_unknown', ['instrument']);
  if (!(PROMOTION_CRITERIA as readonly string[]).includes(input.promotionCriteria)) throw refuse('invalid_input', 'criteria_unknown', ['promotionCriteria']);
  const agreementClauseId = input.instrument === 'collective_agreement' ? input.agreementClauseId ?? null : null;
  if (input.instrument === 'collective_agreement' && agreementClauseId === null) throw refuse('invalid_input', 'clause_required', ['agreementClauseId']);
  const structures = new Set((await allStructures(ctx)).map(row => row.id as string));
  for (const id of input.structureIds) if (!structures.has(id)) throw refuse('invalid_input', 'structure_unknown', ['structureIds']);
  const documentId = input.documentId ?? null;
  if (documentId) await getDocument(ctx, { id: documentId });
  const values = {
    name: requiredText(input.name, 'name'),
    instrument: input.instrument,
    agreementClauseId,
    adoptedOn: input.adoptedOn,
    promotionCriteria: input.promotionCriteria,
    documentId,
    visibleToEmployees: input.visibleToEmployees ?? false,
    structureIds: [...new Set(input.structureIds)],
    note: optionalText(input.note),
  };
  const id = current?.id ?? input.newId ?? newId();
  if (!current) {
    await ctx.tx.insert(compensationPayPlan).values({ id, organizationId: ctx.organization.id, ...values });
    await recordAuditEvent(ctx, { action: 'compensation.pay_plan.created', subject: { kind: payPlanKind, id } });
  }
  else {
    await ctx.tx.update(compensationPayPlan).set({ ...values, version: sql`${compensationPayPlan.version} + 1` }).where(eq(compensationPayPlan.id, id));
    await recordAuditEvent(ctx, {
      action: 'compensation.pay_plan.changed',
      subject: { kind: payPlanKind, id },
      changes: [{
        table: compensationPayPlan,
        id,
        fields: [
          compensationPayPlan.name, compensationPayPlan.instrument, compensationPayPlan.adoptedOn, compensationPayPlan.promotionCriteria,
          compensationPayPlan.documentId, { column: compensationPayPlan.visibleToEmployees, from: current.visibleToEmployees, to: values.visibleToEmployees },
          compensationPayPlan.structureIds,
        ],
      }],
    });
  }
  const [view] = await views(ctx, [await findPlan(ctx, id)]);
  return view!;
});
