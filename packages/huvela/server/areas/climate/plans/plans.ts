import { AsyncLocalStorage } from 'node:async_hooks';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { linkedPersonOf } from '../../../kernel/access';
import { type ClosePlanInput, type OriginKind, type PlansFilter, actionPlanKind, activatePlan as activate, closePlan as close, draftPlan, plan, plans } from '../../../kernel/action-plans';
import { recordAuditEvent } from '../../../kernel/audit';
import { HuvelaError } from '../../../kernel/errors';
import { type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import { Id, newId } from '../../../kernel/ids';
import { LocalDate } from '../../../kernel/time';
import { CLIMATE_PLANS_MANAGE, refuse, requirePermission } from '../surveys/kinds';
import { OUTCOMES, VISIBILITIES, climatePlanFinding as finding } from './schema';
import { type FindingSource, PLAN_TEAM, bankKey, nextComparison, ownerLeft, releasedFinding, respondentAccess, staffAccess } from './source';

export const PLAN_ORIGIN = 'climate.round_finding';
type Finding = typeof finding.$inferSelect;
export type Visibility = typeof VISIBILITIES[number];
export type Outcome = typeof OUTCOMES[number];

const sourceOf = (row: Finding): FindingSource => ({ roundId: row.roundId, cellKey: row.cellKey, kind: row.metricKind, key: row.metricKey });
const wherePlan = (ctx: OperationContext, planId: Id) => and(eq(finding.organizationId, ctx.organization.id), eq(finding.planId, planId));
const notFound = () => new HuvelaError('not_found', { params: { subject: 'action_plan' } });
const denied = () => new HuvelaError('no_access', { i18nKey: 'huvela.climatePlans.errors.plan_scope', details: { rule: 'plan_scope' } });

// The respondent projection borrows the kernel's current state and reason, never its staff view.
// Only a single validated plan id in this transaction is admitted during that nested read.
const publicationRead = new AsyncLocalStorage<{ tx: OperationContext['tx']; planId: Id }>();

/** Internal read for an already-authorized publication or a trusted kernel event. */
export function readPublicationFacts(ctx: OperationContext, planId: Id) {
  return publicationRead.run({ tx: ctx.tx, planId }, () => plan(ctx, { planId }));
}

export const climatePlanOrigin: OriginKind = {
  code: PLAN_ORIGIN,
  labelKey: 'huvela.climatePlans.title',
  managePermission: CLIMATE_PLANS_MANAGE,
  dataClass: 'directory',
  retention: 'climate.action_plans',
  href: ({ id }) => `/huvela/climate/plans/${id}`,
  async visible(ctx, columns) {
    const projection = publicationRead.getStore();
    if (projection?.tx === ctx.tx) return eq(columns.id, projection.planId);
    if (!ctx.can(CLIMATE_PLANS_MANAGE) && !ctx.can(PLAN_TEAM)) return false;
    const rows = await ctx.tx.select().from(finding).where(eq(finding.organizationId, ctx.organization.id));
    const ids: Id[] = [];
    for (const row of rows) {
      const released = await releasedFinding(ctx, sourceOf(row));
      if (!released) continue;
      const access = await staffAccess(ctx, released);
      // A Host-wide management Permission without a matching Grant must never turn team read into manage.
      if (access === 'grant' || (access === 'head' && !ctx.can(CLIMATE_PLANS_MANAGE))) ids.push(row.planId);
    }
    return ids.length ? inArray(columns.id, ids) : sql`false`;
  },
  async activationGuard(ctx, entry) {
    const [row] = await ctx.tx.select().from(finding).where(wherePlan(ctx, entry.id));
    const released = row && await releasedFinding(ctx, sourceOf(row));
    return released && await staffAccess(ctx, released) ? null : { i18nKey: 'huvela.climatePlans.errors.finding_unavailable' };
  },
};

export interface SaveClimatePlan {
  readonly source: FindingSource;
  readonly title: string;
  readonly heard: string;
  readonly objective: string;
  readonly willDo: string;
  readonly ownerPersonId?: Id;
  readonly dueOn: LocalDate;
  readonly visibility: Visibility;
}

function text(value: string, field: string): string {
  const clean = value?.trim();
  if (!clean || clean.length > 2000) throw refuse('invalid_input', 'plan_text', [field]);
  return clean;
}

export const savePlan = defineCommand('climate.savePlan', async (ctx, input: SaveClimatePlan) => {
  if (!ctx.can(CLIMATE_PLANS_MANAGE)) requirePermission(ctx, PLAN_TEAM);
  if (input.source.kind !== 'theme' && (input.source.kind !== 'item' || !bankKey(input.source.key))) {
    throw refuse('invalid_input', 'plan_source', ['source', 'key']);
  }
  const released = await releasedFinding(ctx, input.source);
  if (!released) throw refuse('domain_rule_violated', 'finding_unavailable');
  const access = await staffAccess(ctx, released);
  if (!access) throw denied();
  const me = await linkedPersonOf(ctx);
  const ownerPersonId = input.ownerPersonId ?? me;
  if (!ownerPersonId || (access === 'head' && ownerPersonId !== me)) throw denied();
  if (!VISIBILITIES.includes(input.visibility) || (input.visibility === 'group' && released.scope.kind !== 'unit')) throw refuse('invalid_input', 'plan_visibility', ['visibility']);
  if (!LocalDate.is(input.dueOn)) throw refuse('invalid_input', 'plan_due', ['dueOn']);
  const planId = newId();
  const [row] = await ctx.tx.insert(finding).values({
    organizationId: ctx.organization.id, planId, roundId: input.source.roundId, cellKey: input.source.cellKey,
    metricKind: input.source.kind, metricKey: input.source.key, heard: text(input.heard, 'heard'),
    objective: text(input.objective, 'objective'), willDo: text(input.willDo, 'willDo'), visibility: input.visibility,
  }).returning({ id: finding.id });
  const saved = await draftPlan(ctx, { id: planId, originKind: PLAN_ORIGIN, originRef: row!.id, scope: released.scope, title: input.title, ownerPersonId, dueOn: input.dueOn });
  await recordAuditEvent(ctx, {
    action: 'climate.plan.finding_saved', subject: { kind: actionPlanKind, id: planId },
    changes: [{ table: finding, id: row!.id, fields: [finding.roundId, finding.cellKey, finding.metricKey, finding.visibility, finding.heard, finding.objective, finding.willDo] }],
  });
  return saved;
});

export const getPlan = defineQuery('climate.getPlan', async (ctx, input: { planId: Id }) => {
  const view = await plan(ctx, input);
  if (view.originKind !== PLAN_ORIGIN) throw notFound();
  if (view.access === 'summary') return { plan: view, finding: null };
  const [row] = await ctx.tx.select().from(finding).where(wherePlan(ctx, input.planId));
  if (!row) throw notFound();
  const source = sourceOf(row);
  const released = await releasedFinding(ctx, source);
  const staff = released && await staffAccess(ctx, released);
  if (!staff && view.owner.personId !== await linkedPersonOf(ctx)) throw notFound();
  return {
    plan: view,
    finding: {
      heard: row.heard, objective: row.objective, willDo: row.willDo, visibility: row.visibility,
      source: staff ? { ...source, href: ctx.can('huvela.climate_results.read') ? `/huvela/climate/rounds/${source.roundId}/results` : '/huvela/team/listening' } : null,
      outcome: row.outcome, version: row.version,
      ownerLeft: view.scope.kind === 'unit' && staff === 'grant' && released !== null && await ownerLeft(ctx, view.owner.personId, released),
      comparison: staff && released ? await nextComparison(ctx, source, released) : null,
      canRecord: view.state !== 'draft' && view.state !== 'cancelled' && view.owner.personId === await linkedPersonOf(ctx),
    },
  };
});

async function managedVersion(ctx: OperationContext, planId: Id) {
  const view = await getPlan(ctx, { planId });
  if (!view.finding?.source || view.plan.access !== 'manage') throw denied();
  return view.plan.version;
}

export const activatePlan = defineCommand('climate.activatePlan', async (ctx, input: { planId: Id }) => {
  const version = await managedVersion(ctx, input.planId);
  ctx.expectVersion(version);
  return activate(ctx, input, { expectedVersion: version });
});

export const closePlan = defineCommand('climate.closePlan', async (ctx, input: ClosePlanInput) => {
  const version = await managedVersion(ctx, input.planId);
  ctx.expectVersion(version);
  return close(ctx, input, { expectedVersion: version });
});

export const recordOutcome = defineCommand('climate.recordOutcome', async (ctx, input: { planId: Id; outcome: Outcome }) => {
  const view = await plan(ctx, input);
  if (view.originKind !== PLAN_ORIGIN) throw notFound();
  if (view.owner.personId !== await linkedPersonOf(ctx)) throw denied();
  if (view.state === 'draft' || view.state === 'cancelled') throw refuse('domain_rule_violated', 'plan_not_published');
  if (!OUTCOMES.includes(input.outcome)) throw refuse('invalid_input', 'plan_outcome', ['outcome']);
  const [row] = await ctx.tx.select().from(finding).where(wherePlan(ctx, input.planId)).for('update');
  if (!row) throw notFound();
  ctx.expectVersion(row.version);
  await ctx.tx.update(finding).set({ outcome: input.outcome, version: row.version + 1 }).where(wherePlan(ctx, input.planId));
  await recordAuditEvent(ctx, { action: 'climate.plan.outcome_recorded', subject: { kind: actionPlanKind, id: input.planId },
    changes: [{ table: finding, id: row.id, fields: [{ column: finding.outcome, to: input.outcome }] }],
  });
  return { outcome: input.outcome, version: row.version + 1 };
});

export const actionPlans = defineQuery('climate.actionPlans', async (ctx, filter: Omit<PlansFilter, 'origins'>) => {
  const page = await plans(ctx, { ...filter, origins: [PLAN_ORIGIN] });
  const items = await Promise.all(page.items.map(async (row) => {
    const view = await plan(ctx, { planId: Id.parse(row.id) });
    return { ...row, source: 'climate' as const, scope: view.scope, ownerPersonId: view.owner.personId };
  }));
  return { ...page, items };
});

export const myPlans = defineQuery('climate.myPlans', async (ctx, _input: Record<string, never>) => {
  requirePermission(ctx, 'huvela.self.use');
  const rows = await ctx.tx.select().from(finding).where(eq(finding.organizationId, ctx.organization.id)).orderBy(finding.id);
  const visible = [];
  for (const row of rows) {
    const released = await releasedFinding(ctx, sourceOf(row));
    if (!released || !(await respondentAccess(ctx, released, row.visibility))) continue;
    const view = await readPublicationFacts(ctx, row.planId);
    if (view.state === 'draft' || view.state === 'cancelled') continue;
    visible.push({ id: view.id, title: view.title, state: view.state, dueOn: view.dueOn,
      heard: row.heard, willDo: row.willDo, reason: view.state === 'not_pursued' ? view.closeReason : null,
      publishedAt: row.publishedAt, closedAt: row.closedAt, seriesId: released.release.round.seriesId,
      sourceRoundId: row.roundId, actionsDone: view.progress?.done ?? 0,
    });
  }
  return visible;
});
