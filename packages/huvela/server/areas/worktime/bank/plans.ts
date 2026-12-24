/**
 * Hour Bank Plans (ADR 0043): per Legal Entity, with immutable versions.
 *
 * - `saveHourBankPlan(ctx, { legalEntityId, planId?, code, name, version })`: a new plan or a new
 *   version of one, under `huvela.time.configure`. A version is never changed: existing lots keep
 *   their expiry, factor and premium; new credits follow the new version.
 * - `hourBankPlans(ctx, { legalEntityId? })`: the plans with every version.
 *
 * The window is bounded at posting by the resolved `worktime.hour_bank_window` for the modality
 * (Brazil: same month, six months by individual written agreement, a year by collective agreement;
 * values in the pack's datasets).
 */
import { and, asc, eq, inArray } from 'drizzle-orm';
import { recordAuditEvent } from '../../../kernel/audit';
import { type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { getLegalEntity } from '../../../kernel/structure';
import { LocalDate } from '../../../kernel/time';
import { actorId, cleanText, refusal } from './shared';
import { parseFactor } from './domain/ledger';
import { hourBankPlanKind } from './kinds';
import {
  type BankModality, FEED_KINDS, type Feeds, type NegativeAtTermination, worktimeHourBankPlan, worktimeHourBankPlanVersion,
} from './schema';

export type PlanVersionRow = typeof worktimeHourBankPlanVersion.$inferSelect;

export interface PlanVersionInput {
  readonly effectiveFrom: LocalDate;
  readonly modality: BankModality;
  readonly windowMonths: number;
  readonly feeds: Feeds;
  readonly creditFactor: string;
  readonly dailyCreditMaxSeconds?: number | null;
  readonly balanceMaxSeconds?: number | null;
  readonly negativeMaxSeconds?: number;
  readonly negativeAtTermination: NegativeAtTermination;
  readonly discountBasis?: string | null;
  readonly expiryWarningDays?: readonly number[];
}

export interface SavePlanInput {
  readonly legalEntityId: Id;
  readonly planId?: Id | null;
  readonly code: string;
  readonly name: string;
  readonly version: PlanVersionInput;
  readonly id?: Id;
}

export interface PlanVersionView extends PlanVersionInput {
  readonly id: Id;
  readonly number: number;
  readonly recordedAt: string;
}

export interface PlanView {
  readonly id: Id;
  readonly legalEntityId: Id;
  readonly code: string;
  readonly name: string;
  readonly active: boolean;
  readonly versions: readonly PlanVersionView[];
  readonly version: number;
}

const CODE = /^[a-z][a-z0-9_]{0,39}$/;

function checkVersion(input: PlanVersionInput): void {
  if (!Number.isInteger(input.windowMonths) || input.windowMonths < 1 || input.windowMonths > 24) throw refusal('bank', 'invalid_input', 'window_out_of_range', 'version.windowMonths');
  try {
    parseFactor(input.creditFactor);
  }
  catch {
    throw refusal('bank', 'invalid_input', 'factor_invalid', 'version.creditFactor');
  }
  for (const kind of FEED_KINDS) {
    if (input.feeds[kind] !== 'bank' && input.feeds[kind] !== 'pay') throw refusal('bank', 'invalid_input', 'feeds_incomplete', 'version.feeds');
  }
  for (const [field, value] of [['dailyCreditMaxSeconds', input.dailyCreditMaxSeconds], ['balanceMaxSeconds', input.balanceMaxSeconds], ['negativeMaxSeconds', input.negativeMaxSeconds]] as const) {
    if (value !== undefined && value !== null && (!Number.isInteger(value) || value < 0 || value > 2000 * 3600)) throw refusal('bank', 'invalid_input', 'limit_out_of_range', `version.${field}`);
  }
  if (input.negativeAtTermination === 'discount_with_basis' && !cleanText('bank', input.discountBasis, 'version.discountBasis')) {
    throw refusal('bank', 'invalid_input', 'discount_basis_required', 'version.discountBasis');
  }
  const warnings = input.expiryWarningDays ?? [30, 7];
  if (warnings.length > 4 || warnings.some(days => !Number.isInteger(days) || days < 1 || days > 120)) throw refusal('bank', 'invalid_input', 'warnings_out_of_range', 'version.expiryWarningDays');
}

function versionView(row: PlanVersionRow): PlanVersionView {
  return {
    id: row.id,
    number: row.number,
    effectiveFrom: row.effectiveFrom,
    modality: row.modality,
    windowMonths: row.windowMonths,
    feeds: row.feeds,
    creditFactor: row.creditFactor,
    dailyCreditMaxSeconds: row.dailyCreditMaxSeconds,
    balanceMaxSeconds: row.balanceMaxSeconds,
    negativeMaxSeconds: row.negativeMaxSeconds,
    negativeAtTermination: row.negativeAtTermination,
    discountBasis: row.discountBasis,
    expiryWarningDays: row.expiryWarningDays,
    recordedAt: row.recordedAt,
  };
}

export const saveHourBankPlan = defineCommand('worktime.saveHourBankPlan', async (ctx, input: SavePlanInput): Promise<PlanView> => {
  if (!ctx.can('huvela.time.configure')) throw refusal('bank', 'no_access', 'configure_required');
  await getLegalEntity(ctx, { id: input.legalEntityId });
  const name = cleanText('bank', input.name, 'name', 120);
  if (name === null) throw refusal('bank', 'invalid_input', 'name_required', 'name');
  if (!CODE.test(input.code)) throw refusal('bank', 'invalid_input', 'code_invalid', 'code');
  checkVersion(input.version);
  const effectiveFrom = LocalDate.parse(input.version.effectiveFrom);
  let planId: Id;
  let created = false;
  if (input.planId) {
    const [plan] = await ctx.tx.select().from(worktimeHourBankPlan)
      .where(and(eq(worktimeHourBankPlan.organizationId, ctx.organization.id), eq(worktimeHourBankPlan.id, input.planId), eq(worktimeHourBankPlan.legalEntityId, input.legalEntityId)))
      .for('update');
    if (!plan) throw refusal('bank', 'not_found', 'plan_not_found');
    ctx.expectVersion(plan.version);
    await ctx.tx.update(worktimeHourBankPlan).set({ name, version: plan.version + 1 }).where(eq(worktimeHourBankPlan.id, plan.id));
    planId = plan.id;
  }
  else {
    const [plan] = await ctx.tx.insert(worktimeHourBankPlan).values({
      ...(input.id ? { id: input.id } : {}),
      organizationId: ctx.organization.id,
      legalEntityId: input.legalEntityId,
      code: input.code,
      name,
    }).returning();
    planId = plan!.id;
    created = true;
  }
  const existing = await ctx.tx.select().from(worktimeHourBankPlanVersion)
    .where(and(eq(worktimeHourBankPlanVersion.organizationId, ctx.organization.id), eq(worktimeHourBankPlanVersion.planId, planId)));
  const last = existing.reduce((max, row) => Math.max(max, row.number), 0);
  const lastFrom = existing.find(row => row.number === last)?.effectiveFrom;
  if (lastFrom !== undefined && effectiveFrom <= lastFrom) throw refusal('bank', 'invalid_input', 'version_not_after_previous', 'version.effectiveFrom');
  const [version] = await ctx.tx.insert(worktimeHourBankPlanVersion).values({
    organizationId: ctx.organization.id,
    planId,
    legalEntityId: input.legalEntityId,
    number: last + 1,
    effectiveFrom,
    modality: input.version.modality,
    windowMonths: input.version.windowMonths,
    feeds: input.version.feeds,
    creditFactor: input.version.creditFactor.trim(),
    dailyCreditMaxSeconds: input.version.dailyCreditMaxSeconds ?? null,
    balanceMaxSeconds: input.version.balanceMaxSeconds ?? null,
    negativeMaxSeconds: input.version.negativeMaxSeconds ?? 0,
    negativeAtTermination: input.version.negativeAtTermination,
    discountBasis: cleanText('bank', input.version.discountBasis, 'version.discountBasis'),
    expiryWarningDays: [...(input.version.expiryWarningDays ?? [30, 7])],
    recordedAt: ctx.clock.now(),
    recordedBy: actorId(ctx),
  }).returning();
  await recordAuditEvent(ctx, {
    action: created ? 'worktime.hour_bank_plan.created' : 'worktime.hour_bank_plan.versioned',
    subject: { kind: hourBankPlanKind, id: planId, legalEntityId: input.legalEntityId },
    changes: [{ table: worktimeHourBankPlanVersion, id: version!.id, fields: [
      { column: worktimeHourBankPlanVersion.modality, to: input.version.modality },
      { column: worktimeHourBankPlanVersion.windowMonths, to: input.version.windowMonths },
      { column: worktimeHourBankPlanVersion.effectiveFrom, to: effectiveFrom },
    ] }],
  });
  const [view] = await planViews(ctx, { ids: [planId] });
  return view!;
});

async function planViews(ctx: OperationContext, input: { ids?: readonly Id[]; legalEntityId?: Id }): Promise<PlanView[]> {
  const plans = await ctx.tx.select().from(worktimeHourBankPlan)
    .where(and(
      eq(worktimeHourBankPlan.organizationId, ctx.organization.id),
      input.ids ? inArray(worktimeHourBankPlan.id, [...input.ids]) : undefined,
      input.legalEntityId ? eq(worktimeHourBankPlan.legalEntityId, input.legalEntityId) : undefined,
    ))
    .orderBy(asc(worktimeHourBankPlan.code));
  if (plans.length === 0) return [];
  const versions = await ctx.tx.select().from(worktimeHourBankPlanVersion)
    .where(and(eq(worktimeHourBankPlanVersion.organizationId, ctx.organization.id), inArray(worktimeHourBankPlanVersion.planId, plans.map(plan => plan.id))))
    .orderBy(asc(worktimeHourBankPlanVersion.number));
  return plans.map(plan => ({
    id: plan.id,
    legalEntityId: plan.legalEntityId,
    code: plan.code,
    name: plan.name,
    active: plan.active,
    versions: versions.filter(row => row.planId === plan.id).map(versionView),
    version: plan.version,
  }));
}

/** The Organization's Hour Bank Plans (settings, not personal data: Host Permission only). */
export const hourBankPlans = defineQuery('worktime.hourBankPlans', async (ctx, input: { legalEntityId?: Id }): Promise<readonly PlanView[]> => {
  return planViews(ctx, input.legalEntityId ? { legalEntityId: input.legalEntityId } : {});
});

/** One plan version by id (the Arrangement names a version). */
export async function planVersion(ctx: OperationContext, id: Id, legalEntityId?: Id): Promise<PlanVersionRow | null> {
  const table = worktimeHourBankPlanVersion;
  const [row] = await ctx.tx.select().from(table)
    .where(and(eq(table.organizationId, ctx.organization.id), eq(table.id, id), legalEntityId ? eq(table.legalEntityId, legalEntityId) : undefined));
  return row ?? null;
}
