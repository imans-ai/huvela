/**
 * Lapsed clause reviews: when a Collective Agreement's term ends with no successor, its clauses
 * stop being candidates and base pay is left untouched; for each typed clause on a `pay` parameter
 * that keeps a value over time (the salary floor), HR decides per Legal Entity of its scope whether
 * to continue it as a Company Policy from a date (with the warning that a continued benefit may
 * become contractual), stop it from a date, or keep it provisionally until a review date.
 *
 * - `lapsedClauses`: the reviews, computed on read from the agreements, each with its decision when
 *   one was taken.
 * - `decideLapsedClause`: records the decision, or changes it (send the decision's version);
 *   `continue_as_policy` writes the clause's last value as a Company Policy version from the date.
 *
 * The readjustment parameters never lapse: a readjustment is applied once, by a Collective
 * Adjustment. The blocking finding a payroll run carries until the decision is the payroll area's.
 */
import { and, eq } from 'drizzle-orm';
import { recordAuditEvent } from '../../../kernel/audit';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { type RuleEntry, getAgreement, listAgreements, setCompanyPolicy } from '../../../kernel/rules';
import { type Instant, LocalDate } from '../../../kernel/time';
import { salaryFloor } from '../base/ports';
import { type LapsedDecision, lapsedRefusal } from './domain/adjustment';
import { notFound, refuse } from './errors';
import { adjustmentToday, lapsedClauseKind } from './kinds';
import { payLapsedClause } from './schema';

/** The `pay` parameters a lapsed clause review is opened for. */
export const LAPSING_PARAMETERS: readonly string[] = [salaryFloor.key];

export interface LapsedClauseView {
  readonly agreementId: Id;
  readonly agreementTitle: string;
  readonly clauseId: Id;
  readonly clauseNumber: string;
  readonly clauseTitle: string;
  readonly parameterKey: string;
  readonly parameterLabelKey: string;
  /** The first day after the agreement's term. */
  readonly lapsedOn: LocalDate;
  readonly legalEntityId: Id;
  readonly legalEntityName: string;
  /** The clause's last value, in its wire form. */
  readonly value: RuleEntry;
  readonly decision: {
    readonly id: Id;
    readonly decision: LapsedDecision;
    readonly from: LocalDate | null;
    readonly reviewOn: LocalDate | null;
    readonly note: string | null;
    readonly decidedAt: Instant;
    readonly version: number;
  } | null;
}

const actorOf = (ctx: OperationContext): string => (ctx.actor.kind === 'user' ? ctx.actor.userId : ctx.actor.actsAsUserId ?? `machine:${ctx.actor.principalId}`);

/** Every lapsed `pay` clause, per Legal Entity, without its decision. */
async function lapsedOf(ctx: OperationContext, legalEntityId: Id | null, parameters: readonly string[], today: LocalDate): Promise<Omit<LapsedClauseView, 'decision'>[]> {
  const out: Omit<LapsedClauseView, 'decision'>[] = [];
  for (const summary of (await listAgreements(ctx, { on: today })).agreements) {
    if (summary.principalId !== null || summary.validTo === null || LocalDate.compare(summary.validTo, today) >= 0) continue;
    const detail = await getAgreement(ctx, { id: summary.id, on: summary.validTo });
    if (detail.successors.length > 0) continue;
    for (const clause of detail.clauses) {
      const parameter = clause.parameter;
      if (!parameter || !parameters.includes(parameter.key) || clause.current === null || clause.current.value === null) continue;
      const entities = new Map(detail.scope.map(line => [line.legalEntityId, line.legalEntityName]));
      for (const [id, name] of entities) {
        if (legalEntityId !== null && id !== legalEntityId) continue;
        out.push({
          agreementId: detail.id,
          agreementTitle: detail.title,
          clauseId: clause.id,
          clauseNumber: clause.number,
          clauseTitle: clause.title,
          parameterKey: parameter.key,
          parameterLabelKey: parameter.labelKey,
          lapsedOn: LocalDate.addDays(summary.validTo, 1),
          legalEntityId: id,
          legalEntityName: name,
          value: clause.current.value,
        });
      }
    }
  }
  return out;
}

/** The lapsed clause reviews, oldest lapse first, each with its decision when one was taken. */
/** Shared review book, scoped to the caller's own parameters. Callers authorize their operation. */
export async function lapsedRuleReviews(ctx: OperationContext, input: { legalEntityId?: Id | null; parameters: readonly string[]; on?: LocalDate }): Promise<LapsedClauseView[]> {
  const items = await lapsedOf(ctx, input.legalEntityId ?? null, input.parameters, input.on ?? adjustmentToday(ctx));
  if (items.length === 0) return [];
  const decisions = await ctx.tx.select().from(payLapsedClause).where(eq(payLapsedClause.organizationId, ctx.organization.id));
  return items
    .map((item) => {
      const found = decisions.find(row => row.clauseId === item.clauseId && row.legalEntityId === item.legalEntityId);
      return {
        ...item,
        decision: found
          ? { id: found.id, decision: found.decision, from: found.fromDate, reviewOn: found.reviewOn, note: found.note, decidedAt: found.decidedAt, version: found.version }
          : null,
      };
    })
    .sort((a, b) => LocalDate.compare(a.lapsedOn, b.lapsedOn));
}

export const lapsedClauses = defineQuery('pay.lapsedClauses', (ctx, input: { legalEntityId?: Id | null }) =>
  lapsedRuleReviews(ctx, { ...input, parameters: LAPSING_PARAMETERS }));

export interface DecideLapsedClauseInput {
  readonly clauseId: Id;
  readonly legalEntityId: Id;
  readonly decision: LapsedDecision;
  /** `continue_as_policy` and `stop_from`: the first day the decision holds, on or after the lapse. */
  readonly from?: LocalDate | null;
  /** `provisional_pending_successor`: when to look again. */
  readonly reviewOn?: LocalDate | null;
  readonly note?: string | null;
}

/**
 * Decides one lapsed clause for a Legal Entity, or changes the decision (send its version).
 * `continue_as_policy` writes the clause's last value as a Company Policy version from the date.
 */
export async function decideLapsedRule(ctx: CommandContext, input: DecideLapsedClauseInput, parameters: readonly string[]): Promise<LapsedClauseView> {
  const item = (await lapsedOf(ctx, input.legalEntityId, parameters, adjustmentToday(ctx))).find(candidate => candidate.clauseId === input.clauseId);
  if (!item) throw notFound('pay_lapsed_clause');
  const from = input.decision === 'provisional_pending_successor' ? null : input.from ?? null;
  const reviewOn = input.decision === 'provisional_pending_successor' ? input.reviewOn ?? null : null;
  const refusal = lapsedRefusal({ decision: input.decision, from, reviewOn, lapsedOn: item.lapsedOn });
  if (refusal) throw refuse('invalid_input', refusal, [refusal.startsWith('review') ? 'reviewOn' : 'from']);
  const note = input.note?.trim() || null;
  const [existing] = await ctx.tx.select().from(payLapsedClause)
    .where(and(eq(payLapsedClause.organizationId, ctx.organization.id), eq(payLapsedClause.legalEntityId, input.legalEntityId), eq(payLapsedClause.clauseId, input.clauseId)))
    .limit(1).for('update');
  if (existing) ctx.expectVersion(existing.version);
  else ctx.expectVersion(0);
  if (input.decision === 'continue_as_policy') {
    await setCompanyPolicy(ctx, {
      legalEntityId: input.legalEntityId,
      parameterKey: item.parameterKey,
      from: from!,
      value: item.value,
      note: note ?? `${item.agreementTitle} — ${item.clauseNumber}`,
    });
  }
  const values = { decision: input.decision, fromDate: from, reviewOn, note, decidedBy: actorOf(ctx), decidedAt: ctx.clock.now() };
  const [written] = existing
    ? await ctx.tx.update(payLapsedClause).set({ ...values, version: existing.version + 1 })
        .where(and(eq(payLapsedClause.organizationId, ctx.organization.id), eq(payLapsedClause.id, existing.id)))
        .returning()
    : await ctx.tx.insert(payLapsedClause).values({
        organizationId: ctx.organization.id,
        legalEntityId: input.legalEntityId,
        agreementId: item.agreementId,
        clauseId: item.clauseId,
        parameterKey: item.parameterKey,
        lapsedOn: item.lapsedOn,
        ...values,
      }).returning();
  await recordAuditEvent(ctx, {
    action: existing ? 'pay.lapsed_clause.redecided' : 'pay.lapsed_clause.decided',
    subject: { kind: lapsedClauseKind, id: written!.id, legalEntityId: input.legalEntityId },
    ...(note ? { reason: note } : {}),
    changes: [{ table: payLapsedClause, id: written!.id, fields: [{ column: payLapsedClause.decision, from: existing?.decision ?? null, to: input.decision }, payLapsedClause.fromDate, payLapsedClause.reviewOn] }],
  });
  return {
    ...item,
    decision: { id: written!.id, decision: written!.decision, from: written!.fromDate, reviewOn: written!.reviewOn, note: written!.note, decidedAt: written!.decidedAt, version: written!.version },
  };
}

export const decideLapsedClause = defineCommand('pay.decideLapsedClause', (ctx, input: DecideLapsedClauseInput) => decideLapsedRule(ctx, input, LAPSING_PARAMETERS));
