/**
 * The queries of the `action-plans` kernel module (ADR 0172):
 *
 * - `plan(ctx, { planId })`: one plan as the viewer reaches it. Someone who manages it or sees it
 *   gets everything: its actions, its Plan Updates and its progress. An action owner gets the
 *   summary and their own actions only.
 * - `plans(ctx, filter)`: the shared view, every Origin Kind's plans the viewer reaches, each row
 *   checked by its Origin Kind's predicate, with the summaries of the registered sources (safety's
 *   Actions) beside them. Being listed opens nothing.
 * - `myActions(ctx)`: the viewer's own actions on plans that are no longer drafts.
 *
 * Overdue is computed when read, on the plan's time zone; nothing stores it.
 */
import { type SQL, and, asc, desc, eq, inArray, ne } from 'drizzle-orm';
import { linkedPersonOf } from '../access';
import { type ListPage, type OperationContext, defineQuery, matchesWords, pageOf, searchWords } from '../http';
import type { Id } from '../ids';
import { people } from '../people-port';
import { type Instant, LocalDate, TimeZone, today } from '../time';
import { type PlanAccess, accessOf, reachOf } from './access';
import { notFound, refuse } from './kinds';
import { type ActionRow, type PlanRow, scopeOf } from './plans';
import { type ActionSummary, type ActionSummarySource, type PlanScope, type SummaryFilter, originKindOf, registeredOriginKinds, registeredSummarySources } from './registry';
import { type ActionState, type PlanState, type UpdateStatus, actionPlansAction, actionPlansPlan, actionPlansUpdate } from './schema';

/** A Person as the views show them. */
export interface PersonRef {
  readonly personId: Id;
  readonly name: string | null;
}

export interface ActionView {
  readonly id: Id;
  readonly title: string;
  readonly owner: PersonRef;
  readonly dueOn: LocalDate;
  /** Set when it was rescheduled: the date it had first. */
  readonly originalDueOn: LocalDate | null;
  readonly state: ActionState;
  readonly overdue: boolean;
  readonly dropReason: string | null;
  /** Its owner completed the Task, and the action waits to be completed in the plan. */
  readonly taskDone: boolean;
  readonly mine: boolean;
  readonly version: number;
  readonly can: { readonly complete: boolean; readonly reschedule: boolean; readonly drop: boolean };
}

export interface PlanUpdateView {
  readonly id: Id;
  readonly status: UpdateStatus;
  readonly note: string;
  readonly recordedAt: Instant;
  readonly recordedBy: PersonRef | null;
}

export interface Progress {
  readonly open: number;
  readonly overdue: number;
  readonly done: number;
  readonly dropped: number;
}

export interface PlanView {
  readonly id: Id;
  readonly originKind: string;
  readonly originLabelKey: string;
  readonly originRef: string;
  /** The Origin Kind's page for the plan, which checks its own access. */
  readonly href: string;
  readonly title: string;
  readonly scope: PlanScope;
  readonly owner: PersonRef;
  readonly startsOn: LocalDate | null;
  readonly dueOn: LocalDate | null;
  readonly state: PlanState;
  readonly overdue: boolean;
  /** Why it was not pursued or cancelled. */
  readonly closeReason: string | null;
  readonly version: number;
  /** `summary`: an action owner, who sees only their own actions. */
  readonly access: PlanAccess;
  readonly actions: readonly ActionView[];
  /** Newest first; none for `summary`. */
  readonly updates: readonly PlanUpdateView[];
  /** `null` for `summary`. */
  readonly progress: Progress | null;
  readonly latestStatus: UpdateStatus | null;
  readonly can: { readonly activate: boolean; readonly addAction: boolean; readonly recordUpdate: boolean; readonly close: boolean };
}

/** One row of the shared view: a plan of this module, or a summary of another area's record. */
export interface SharedRow {
  /** `plan:<id>` or `<source key>:<id>`. */
  readonly key: string;
  readonly kind: 'plan' | 'summary';
  readonly id: string;
  /** The Origin Kind's code, or the summary source's key. */
  readonly origin: string;
  readonly originLabelKey: string;
  readonly title: string;
  readonly state: string;
  readonly stateLabelKey: string;
  readonly open: boolean;
  readonly owner: PersonRef | null;
  readonly dueOn: LocalDate | null;
  readonly overdue: boolean;
  /** The plan's actions; `null` for a summary row and for an action owner. */
  readonly progress: Progress | null;
  readonly latestStatus: UpdateStatus | null;
  readonly href: string;
  /** How the viewer reaches the plan; `null` for a summary row. */
  readonly access: PlanAccess | null;
}

export interface PlansFilter {
  /** `open` (default): draft and active plans and open summaries. */
  readonly status?: SummaryFilter['status'];
  /** Origin Kind codes and summary source keys; none: every one. */
  readonly origins?: readonly string[];
  readonly q?: string;
  readonly page?: number;
  readonly pageSize?: number;
}

export interface MyActionView {
  readonly id: Id;
  readonly planId: Id;
  readonly planTitle: string;
  readonly originLabelKey: string;
  readonly title: string;
  readonly dueOn: LocalDate;
  readonly state: ActionState;
  readonly overdue: boolean;
  readonly taskDone: boolean;
  readonly version: number;
  /** The Origin Kind's page for the plan, which checks its own access. */
  readonly href: string;
}

const isOpenPlan = (state: PlanState) => state === 'draft' || state === 'active';

function overdueOn(ctx: OperationContext, dueOn: LocalDate | null, zone: TimeZone): boolean {
  return dueOn !== null && LocalDate.compare(dueOn, today(ctx.clock, zone)) < 0;
}

async function namesOf(ctx: OperationContext, personIds: readonly (Id | null)[]): Promise<ReadonlyMap<Id, string>> {
  const ids = [...new Set(personIds.filter((id): id is Id => id !== null))];
  if (ids.length === 0) return new Map();
  return people(ctx).displayNames(ctx, { personIds: ids, purpose: 'everyday' });
}

const personRef = (names: ReadonlyMap<Id, string>, personId: Id): PersonRef => ({ personId, name: names.get(personId) ?? null });

function progressOf(ctx: OperationContext, actions: readonly ActionRow[], zone: TimeZone): Progress {
  const open = actions.filter(item => item.state === 'open');
  return {
    open: open.length,
    overdue: open.filter(item => overdueOn(ctx, item.dueOn, zone)).length,
    done: actions.filter(item => item.state === 'done').length,
    dropped: actions.filter(item => item.state === 'dropped').length,
  };
}

const hrefOf = (row: Pick<PlanRow, 'id' | 'originKind' | 'originRef'>) => originKindOf(row.originKind)?.href({ id: row.id, originRef: row.originRef }) ?? '';
const labelOf = (code: string) => originKindOf(code)?.labelKey ?? '';

/** The plans the viewer reaches, each with how they reach it, under an extra condition. */
async function reachedPlans(ctx: OperationContext, condition: SQL | undefined): Promise<{ me: Id | null; rows: { plan: PlanRow; access: PlanAccess }[] }> {
  const reach = await reachOf(ctx);
  const rows = await ctx.tx.select({
    plan: actionPlansPlan,
    visible: reach.visible,
    owner: reach.owner,
    actionOwner: reach.actionOwner,
  }).from(actionPlansPlan).where(and(eq(actionPlansPlan.organizationId, ctx.organization.id), reach.where, condition));
  return {
    me: reach.me,
    rows: rows.flatMap((row) => {
      const access = accessOf(ctx, { originKind: row.plan.originKind, visible: row.visible, owner: row.owner, actionOwner: row.actionOwner });
      return access ? [{ plan: row.plan, access }] : [];
    }),
  };
}

async function actionsOfPlans(ctx: OperationContext, planIds: readonly Id[]): Promise<Map<Id, ActionRow[]>> {
  const byPlan = new Map<Id, ActionRow[]>();
  if (planIds.length === 0) return byPlan;
  const rows = await ctx.tx.select().from(actionPlansAction)
    .where(and(eq(actionPlansAction.organizationId, ctx.organization.id), inArray(actionPlansAction.planId, [...planIds])))
    .orderBy(asc(actionPlansAction.position));
  for (const row of rows) byPlan.set(row.planId, [...(byPlan.get(row.planId) ?? []), row]);
  return byPlan;
}

async function latestStatusOf(ctx: OperationContext, planIds: readonly Id[]): Promise<Map<Id, UpdateStatus>> {
  const latest = new Map<Id, UpdateStatus>();
  if (planIds.length === 0) return latest;
  const rows = await ctx.tx.select({ planId: actionPlansUpdate.planId, status: actionPlansUpdate.status }).from(actionPlansUpdate)
    .where(and(eq(actionPlansUpdate.organizationId, ctx.organization.id), inArray(actionPlansUpdate.planId, [...planIds])))
    .orderBy(desc(actionPlansUpdate.recordedAt), desc(actionPlansUpdate.id));
  for (const row of rows) {
    if (!latest.has(row.planId)) latest.set(row.planId, row.status);
  }
  return latest;
}

export const plan = defineQuery('action-plans.plan', async (ctx, input: { planId: Id }): Promise<PlanView> => {
  const { me, rows } = await reachedPlans(ctx, eq(actionPlansPlan.id, input.planId));
  const found = rows[0];
  if (!found) throw notFound();
  const { plan: row, access } = found;
  const all = (await actionsOfPlans(ctx, [row.id])).get(row.id) ?? [];
  const actions = access === 'summary' ? all.filter(item => item.ownerPersonId === me) : all;
  const updates = access === 'summary'
    ? []
    : await ctx.tx.select().from(actionPlansUpdate)
        .where(and(eq(actionPlansUpdate.organizationId, ctx.organization.id), eq(actionPlansUpdate.planId, row.id)))
        .orderBy(desc(actionPlansUpdate.recordedAt), desc(actionPlansUpdate.id));
  const names = await namesOf(ctx, [row.ownerPersonId, ...actions.map(item => item.ownerPersonId), ...updates.map(item => item.recordedByPersonId)]);
  const manage = access === 'manage';
  const running = isOpenPlan(row.state);
  return {
    id: row.id,
    originKind: row.originKind,
    originLabelKey: labelOf(row.originKind),
    originRef: row.originRef,
    href: hrefOf(row),
    title: row.title,
    scope: scopeOf(row),
    owner: personRef(names, row.ownerPersonId),
    startsOn: row.startsOn,
    dueOn: row.dueOn,
    state: row.state,
    overdue: running && overdueOn(ctx, row.dueOn, row.timeZone),
    closeReason: row.closeReason,
    version: row.version,
    access,
    actions: actions.map((item) => {
      const mine = me !== null && item.ownerPersonId === me;
      const open = running && item.state === 'open';
      return {
        id: item.id,
        title: item.title,
        owner: personRef(names, item.ownerPersonId),
        dueOn: item.dueOn,
        originalDueOn: item.originalDueOn === item.dueOn ? null : item.originalDueOn,
        state: item.state,
        overdue: item.state === 'open' && overdueOn(ctx, item.dueOn, row.timeZone),
        dropReason: item.dropReason,
        taskDone: item.taskDoneAt !== null,
        mine,
        version: item.version,
        can: { complete: open && row.state === 'active' && (manage || mine), reschedule: open && manage, drop: open && manage },
      };
    }),
    updates: updates.map(item => ({
      id: item.id,
      status: item.status,
      note: item.note,
      recordedAt: item.recordedAt,
      recordedBy: item.recordedByPersonId ? personRef(names, item.recordedByPersonId) : null,
    })),
    progress: access === 'summary' ? null : progressOf(ctx, all, row.timeZone),
    latestStatus: access === 'summary' ? null : updates[0]?.status ?? null,
    can: {
      activate: manage && row.state === 'draft',
      addAction: manage && running,
      recordUpdate: manage && row.state === 'active',
      close: manage && running,
    },
  };
});

function inStatus(status: SummaryFilter['status'], open: boolean): boolean {
  return status === 'all' || (status === 'open') === open;
}

/** Earliest due date first, then those with none, then by title. */
function byDue(a: SharedRow, b: SharedRow): number {
  if (a.dueOn !== b.dueOn) {
    if (a.dueOn === null) return 1;
    if (b.dueOn === null) return -1;
    return LocalDate.compare(a.dueOn, b.dueOn);
  }
  return a.title.localeCompare(b.title) || a.key.localeCompare(b.key);
}

export const plans = defineQuery('action-plans.plans', async (ctx, input: PlansFilter): Promise<ListPage<SharedRow>> => {
  const status = input.status ?? 'open';
  const origins = new Set(input.origins ?? []);
  const wanted = (origin: string) => origins.size === 0 || origins.has(origin);
  const states: readonly PlanState[] = status === 'open' ? ['draft', 'active'] : status === 'closed' ? ['completed', 'not_pursued', 'cancelled'] : [];
  const { rows } = await reachedPlans(ctx, states.length > 0 ? inArray(actionPlansPlan.state, [...states]) : undefined);
  const reached = rows.filter(row => wanted(row.plan.originKind));
  const ids = reached.map(row => row.plan.id);
  const actions = await actionsOfPlans(ctx, ids);
  const latest = await latestStatusOf(ctx, ids);
  const on = today(ctx.clock, TimeZone.utc);
  const summaries: { source: ActionSummarySource; item: ActionSummary }[] = [];
  for (const source of registeredSummarySources()) {
    if (!wanted(source.key)) continue;
    for (const item of await source.summaries(ctx, { status, on })) {
      if (inStatus(status, item.open)) summaries.push({ source, item });
    }
  }
  const names = await namesOf(ctx, [...reached.map(row => row.plan.ownerPersonId), ...summaries.map(({ item }) => item.ownerPersonId)]);
  const words = searchWords(input.q);
  const all: SharedRow[] = [
    ...reached.map(({ plan: row, access }): SharedRow => {
      const open = isOpenPlan(row.state);
      return {
        key: `plan:${row.id}`,
        kind: 'plan',
        id: row.id,
        origin: row.originKind,
        originLabelKey: labelOf(row.originKind),
        title: row.title,
        state: row.state,
        stateLabelKey: `huvela.action_plans.states.${row.state}`,
        open,
        owner: personRef(names, row.ownerPersonId),
        dueOn: row.dueOn,
        overdue: open && overdueOn(ctx, row.dueOn, row.timeZone),
        progress: access === 'summary' ? null : progressOf(ctx, actions.get(row.id) ?? [], row.timeZone),
        latestStatus: access === 'summary' ? null : latest.get(row.id) ?? null,
        href: hrefOf(row),
        access,
      };
    }),
    ...summaries.map(({ source, item }): SharedRow => ({
      key: `${source.key}:${item.id}`,
      kind: 'summary',
      id: item.id,
      origin: source.key,
      originLabelKey: source.labelKey,
      title: item.title,
      state: item.state,
      stateLabelKey: item.stateLabelKey,
      open: item.open,
      owner: item.ownerPersonId ? personRef(names, item.ownerPersonId) : null,
      dueOn: item.dueOn,
      overdue: item.open && item.overdue,
      progress: null,
      latestStatus: null,
      href: item.href,
      access: null,
    })),
  ];
  return pageOf(all.filter(row => matchesWords(words, row.title, row.owner?.name)).sort(byDue), input);
});

export const myActions = defineQuery('action-plans.myActions', async (ctx, _input: Record<string, never>): Promise<{ items: readonly MyActionView[] }> => {
  const me = await linkedPersonOf(ctx);
  if (!me) return { items: [] };
  const rows = await ctx.tx.select({ action: actionPlansAction, plan: actionPlansPlan })
    .from(actionPlansAction)
    .innerJoin(actionPlansPlan, and(eq(actionPlansPlan.organizationId, actionPlansAction.organizationId), eq(actionPlansPlan.id, actionPlansAction.planId)))
    .where(and(
      eq(actionPlansAction.organizationId, ctx.organization.id),
      eq(actionPlansAction.ownerPersonId, me),
      ne(actionPlansPlan.state, 'draft'),
      inArray(actionPlansPlan.originKind, ['', ...registeredOriginKinds().map(kind => kind.code)]),
    ))
    .orderBy(asc(actionPlansAction.dueOn), asc(actionPlansAction.title));
  const items = rows.map(({ action, plan: row }): MyActionView => ({
    id: action.id,
    planId: row.id,
    planTitle: row.title,
    originLabelKey: labelOf(row.originKind),
    title: action.title,
    dueOn: action.dueOn,
    state: action.state,
    overdue: action.state === 'open' && isOpenPlan(row.state) && overdueOn(ctx, action.dueOn, row.timeZone),
    taskDone: action.taskDoneAt !== null,
    version: action.version,
    href: hrefOf(row),
  }));
  // Open ones first, each group by due date.
  return { items: [...items.filter(item => item.state === 'open'), ...items.filter(item => item.state !== 'open')] };
});

/** A Person who may own an action, as the owner picker lists them. */
export interface ActionOwnerMatch {
  readonly personId: Id;
  readonly displayName: string;
}

const SHORTEST_SEARCH = 2;
const OWNER_MATCHES = 20;

/**
 * People whose names match `text` (two letters at least), to own an action: only for someone who
 * manages the plan, so the directory is not open to every viewer.
 */
export const actionOwners = defineQuery('action-plans.actionOwners', async (ctx, input: { planId: Id; text: string }): Promise<{ items: readonly ActionOwnerMatch[] }> => {
  const { rows } = await reachedPlans(ctx, eq(actionPlansPlan.id, input.planId));
  const found = rows[0];
  if (!found) throw notFound();
  if (found.access !== 'manage') throw refuse('no_access', 'not_managed');
  const text = input.text.trim();
  if (text.length < SHORTEST_SEARCH) return { items: [] };
  const matches = await people(ctx).search(ctx, { text, on: today(ctx.clock, found.plan.timeZone), limit: OWNER_MATCHES });
  return { items: matches.map(match => ({ personId: match.personId, displayName: match.displayName })) };
});
