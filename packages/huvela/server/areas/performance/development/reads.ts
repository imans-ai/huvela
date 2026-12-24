/**
 * What a viewer reads of Development Plans: one Person's plans
 * (`planFor`) as the Person, their manager today, HR with a Grant or a named mentor sees them, and
 * the plans of the viewer's direct reports (`teamPlans`). Every read is projected by role: a mentor
 * gets their own actions and the objective each serves; a manager no cancelled plan and no draft
 * but their own. Derived values are read live, never copied: the "manager" owner (whoever manages
 * the Person now), a competency's current level (`competencies.standing`, under the viewer's
 * access), a contributed kind's status and a reference objective's.
 *
 * Internal to the group; the group's `index.ts` exports the operations.
 */
import { and, asc, eq, inArray } from 'drizzle-orm';
import { linkedPersonOf, linkedUsersOf } from '../../../kernel/access';
import { HuvelaError } from '../../../kernel/errors';
import { type OperationContext, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import type { Instant, LocalDate } from '../../../kernel/time';
import { type LocalizedText, catalogue, standing } from '../../competencies';
import { PERFORMANCE_PARTICIPATE, PERFORMANCE_VIEW } from '../templates/common';
import { type MentorAction, type PlanRole, type ReachedPlan, directReportsOf, managerPersonOf, mentorActions, reachPlans, relationshipsInForce } from './access';
import { type ActionRow, type ObjectiveRow, type PlanRow, developmentToday, notFound, refuse } from './common';
import {
  type ActionState, type ActionTag, type CancelReason, type Drafter, type ObjectiveKind, type ObjectiveState, type OwnerKind, type PlanState, type Progress, SHIPPED_ACTION_KINDS, isOverdue,
  isShippedKind, mayEdit, progressOf,
} from './domain/plans';
import { developmentActionKind, developmentActionKinds, objectiveReferenceKind, objectiveReferenceKinds } from './ports';
import { performanceDevelopmentAction, performanceDevelopmentObjective, performanceDevelopmentPlan } from './schema';

const p = performanceDevelopmentPlan;
const o = performanceDevelopmentObjective;
const a = performanceDevelopmentAction;

export type PlanLens = PlanRole | 'mentor';

export interface PlanPerson {
  readonly personId: Id;
  readonly displayName: string | null;
}

export interface ObjectiveView {
  readonly id: Id;
  readonly version: number;
  readonly kind: ObjectiveKind;
  /** For a reference objective, `met` when its kind says so. */
  readonly state: ObjectiveState;
  readonly text: string | null;
  readonly competency: {
    readonly id: Id;
    readonly name: LocalizedText | null;
    readonly targetLevel: number;
    /** The level assessed now, read live under the viewer's access; `null`: not assessed or not visible. */
    readonly currentLevel: { readonly level: number; readonly name: LocalizedText | null } | null;
  } | null;
  readonly reference: {
    readonly kind: string;
    readonly labelKey: string | null;
    readonly id: string;
    readonly label: string | null;
    readonly href: string | null;
    /** `false` when no area registered the kind: shown as unavailable. */
    readonly available: boolean;
  } | null;
  /** Proposed from a released result version ("Add to my plan"). */
  readonly fromResult: boolean;
}

export interface ActionView {
  readonly id: Id;
  readonly version: number;
  readonly objectiveId: Id | null;
  readonly kind: string;
  /** A contributed kind's label key; `null` for a shipped kind. */
  readonly kindLabelKey: string | null;
  /** The status comes from the contributing area (`false` for a shipped kind). */
  readonly derived: boolean;
  readonly title: string;
  readonly tag: ActionTag | null;
  readonly owner: { readonly kind: OwnerKind; readonly personId: Id | null; readonly displayName: string | null };
  readonly dueOn: LocalDate | null;
  readonly state: ActionState;
  readonly overdue: boolean;
  readonly ref: { readonly id: string; readonly label: string | null; readonly href: string | null } | null;
  readonly link: string | null;
  readonly note: string | null;
  readonly completedOn: LocalDate | null;
  /** What the viewer may record: `state` (any), `cancel` (a derived kind), or nothing. */
  readonly progress: 'state' | 'cancel' | null;
}

export interface PlanView {
  readonly id: Id;
  readonly version: number;
  readonly role: PlanLens;
  readonly person: PlanPerson;
  readonly title: string;
  readonly targetOn: LocalDate | null;
  readonly state: PlanState;
  readonly draftedBy: Drafter;
  readonly drafter: PlanPerson;
  readonly acceptedAt: Instant | null;
  readonly activatedAt: Instant | null;
  /** Activated by the manager for a Person without a user account. */
  readonly notSeenByPerson: boolean;
  readonly closedOn: LocalDate | null;
  readonly cancelReason: CancelReason | null;
  /** "4 of 7 done, 2 overdue" (no percentage). */
  readonly progress: Progress;
  readonly objectives: readonly ObjectiveView[];
  readonly actions: readonly ActionView[];
  readonly can: {
    readonly edit: boolean;
    readonly accept: boolean;
    readonly activate: boolean;
    readonly complete: boolean;
    readonly cancel: boolean;
  };
}

export interface PersonPlans {
  readonly person: PlanPerson & { readonly hasAccount: boolean };
  /** How the viewer reads this Person's plans. */
  readonly lens: PlanLens;
  readonly active: PlanView | null;
  readonly draft: PlanView | null;
  /** Completed and cancelled plans, newest first. */
  readonly past: readonly PlanView[];
  /** Whether the viewer may draft a plan for this Person now. */
  readonly canDraft: boolean;
}

interface Facts {
  readonly ctx: OperationContext;
  readonly viewer: Id | null;
  readonly on: LocalDate;
  readonly names: ReadonlyMap<Id, string>;
  readonly accounts: ReadonlyMap<Id, string>;
  readonly managers: ReadonlyMap<Id, Id | null>;
  readonly competencies: ReadonlyMap<string, LocalizedText>;
  readonly levels: ReadonlyMap<string, { readonly level: number; readonly name: LocalizedText | null }>;
}

const person = (facts: Facts, personId: Id): PlanPerson => ({ personId, displayName: facts.names.get(personId) ?? null });

async function objectiveView(facts: Facts, plan: PlanRow, row: ObjectiveRow): Promise<ObjectiveView> {
  let state = row.state;
  let reference: ObjectiveView['reference'] = null;
  if (row.kind === 'reference' && row.referenceKind && row.referenceId) {
    const kind = objectiveReferenceKind(row.referenceKind);
    const status = kind ? await kind.status(facts.ctx, { personId: plan.personId, ref: row.referenceId }) : null;
    if (status?.met && state === 'open') state = 'met';
    reference = { kind: row.referenceKind, labelKey: kind?.labelKey ?? null, id: row.referenceId, label: status?.label ?? null, href: status?.href ?? null, available: kind !== null };
  }
  return {
    id: row.id,
    version: row.version,
    kind: row.kind,
    state,
    text: row.text,
    competency: row.kind === 'competency' && row.competencyId
      ? {
          id: row.competencyId,
          name: facts.competencies.get(row.competencyId) ?? null,
          targetLevel: row.targetLevel ?? 0,
          currentLevel: facts.levels.get(`${plan.relationshipId}:${row.competencyId}`) ?? null,
        }
      : null,
    reference,
    fromResult: row.sourceResultVersionId !== null,
  };
}

async function actionView(facts: Facts, plan: PlanRow, role: PlanLens, row: ActionRow): Promise<ActionView> {
  const shipped = isShippedKind(row.kind);
  const kind = shipped ? null : developmentActionKind(row.kind);
  const status = kind && row.externalRef ? await kind.status(facts.ctx, { personId: plan.personId, ref: row.externalRef, actionId: row.id }) : null;
  const state = row.state === 'cancelled' ? 'cancelled' : (status?.state ?? row.state);
  const ownerPersonId = row.ownerKind === 'person' ? plan.personId : row.ownerKind === 'manager' ? facts.managers.get(plan.relationshipId) ?? null : row.ownerPersonId;
  const writer = role === 'person' || role === 'manager' || (role === 'mentor' && row.ownerPersonId === facts.viewer);
  const open = plan.state === 'active' && state !== 'cancelled';
  return {
    id: row.id,
    version: row.version,
    objectiveId: row.objectiveId,
    kind: row.kind,
    kindLabelKey: kind?.labelKey ?? null,
    derived: !shipped,
    title: row.title,
    tag: row.tag,
    owner: { kind: row.ownerKind, personId: ownerPersonId, displayName: ownerPersonId ? facts.names.get(ownerPersonId) ?? null : null },
    dueOn: row.dueOn,
    state,
    overdue: isOverdue({ state, dueOn: row.dueOn }, facts.on),
    ref: row.externalRef ? { id: row.externalRef, label: status?.label ?? null, href: status?.href ?? null } : null,
    link: row.link,
    note: row.note,
    completedOn: row.completedOn,
    progress: writer && open ? (shipped ? 'state' : 'cancel') : null,
  };
}

async function planView(facts: Facts, plan: PlanRow, role: PlanLens, objectives: readonly ObjectiveRow[], actions: readonly ActionRow[]): Promise<PlanView> {
  const actionViews = await Promise.all(actions.map(row => actionView(facts, plan, role, row)));
  const side = role === 'person' || role === 'manager' ? role : null;
  const hasAccount = facts.accounts.has(plan.personId);
  return {
    id: plan.id,
    version: plan.version,
    role,
    person: person(facts, plan.personId),
    title: plan.title,
    targetOn: plan.targetOn,
    state: plan.state,
    draftedBy: plan.draftedBy,
    drafter: person(facts, plan.draftedByPersonId),
    acceptedAt: plan.acceptedAt,
    activatedAt: plan.activatedAt,
    notSeenByPerson: plan.notSeenByPerson,
    closedOn: plan.closedOn,
    cancelReason: plan.cancelReason,
    progress: progressOf(actionViews, facts.on),
    objectives: await Promise.all(objectives.map(row => objectiveView(facts, plan, row))),
    actions: actionViews,
    can: {
      edit: side !== null && mayEdit(plan.state, plan.draftedBy, side),
      accept: side === 'person' && plan.state === 'draft' && plan.draftedBy === 'manager',
      activate: side === 'manager' && plan.state === 'draft' && plan.draftedBy === 'manager' && !hasAccount,
      complete: side !== null && plan.state === 'active',
      cancel: side !== null && (plan.state === 'active' || plan.state === 'draft'),
    },
  };
}

/** The current levels of the competencies the plans name, by relationship, read under the viewer's access. */
async function currentLevels(ctx: OperationContext, plans: readonly PlanRow[], objectives: readonly ObjectiveRow[]): Promise<Map<string, { level: number; name: LocalizedText | null }>> {
  const levels = new Map<string, { level: number; name: LocalizedText | null }>();
  if (!ctx.can('huvela.competencies.view')) return levels;
  const relationships = new Set(plans.filter(plan => objectives.some(row => row.planId === plan.id && row.kind === 'competency')).map(plan => plan.relationshipId));
  for (const relationshipId of relationships) {
    try {
      const view = await standing(ctx, { relationshipId });
      for (const entry of view.entries) {
        if (entry.assessed) levels.set(`${relationshipId}:${entry.competencyId}`, { level: entry.assessed.level, name: entry.assessed.levelName });
      }
    }
    catch (error) {
      if (!HuvelaError.is(error)) throw error;
    }
  }
  return levels;
}

/** Everything the views of some plans need, read once. */
async function factsFor(ctx: OperationContext, plans: readonly PlanRow[], objectives: readonly ObjectiveRow[], actions: readonly ActionRow[], extraPeople: readonly Id[] = []): Promise<Facts> {
  const managers = new Map<Id, Id | null>();
  for (const plan of plans) if (!managers.has(plan.relationshipId)) managers.set(plan.relationshipId, await managerPersonOf(ctx, plan.relationshipId));
  const personIds = [
    ...plans.flatMap(plan => [plan.personId, plan.draftedByPersonId]),
    ...actions.flatMap(row => (row.ownerPersonId ? [row.ownerPersonId] : [])),
    ...[...managers.values()].flatMap(id => (id ? [id] : [])),
    ...extraPeople,
  ];
  const ids = [...new Set(personIds)];
  const names = ids.length > 0 ? await people(ctx).displayNames(ctx, { personIds: ids, purpose: 'everyday' }) : new Map<Id, string>();
  const competencies = objectives.some(row => row.kind === 'competency')
    ? new Map((await catalogue(ctx, {})).map(entry => [entry.id as string, entry.name]))
    : new Map<string, LocalizedText>();
  return {
    ctx,
    viewer: await linkedPersonOf(ctx),
    on: developmentToday(ctx),
    names,
    accounts: await linkedUsersOf(ctx, [...new Set(plans.map(plan => plan.personId).concat(extraPeople))]),
    managers,
    competencies,
    levels: await currentLevels(ctx, plans, objectives),
  };
}

async function contentOf(ctx: OperationContext, planIds: readonly Id[]): Promise<{ objectives: ObjectiveRow[]; actions: ActionRow[] }> {
  if (planIds.length === 0) return { objectives: [], actions: [] };
  const objectives = await ctx.tx.select().from(o).where(and(eq(o.organizationId, ctx.organization.id), inArray(o.planId, [...planIds]))).orderBy(asc(o.position), asc(o.id));
  const actions = await ctx.tx.select().from(a).where(and(eq(a.organizationId, ctx.organization.id), inArray(a.planId, [...planIds]))).orderBy(asc(a.position), asc(a.id));
  return { objectives, actions };
}

async function viewsOf(ctx: OperationContext, reached: readonly ReachedPlan[], mentoring: readonly MentorAction[], extraPeople: readonly Id[] = []): Promise<PlanView[]> {
  const plans = reached.map(item => item.row);
  const { objectives, actions } = await contentOf(ctx, plans.map(plan => plan.id));
  const mentorPlans = new Map<Id, PlanRow>();
  for (const entry of mentoring) if (!reached.some(item => item.row.id === entry.plan.id)) mentorPlans.set(entry.plan.id, entry.plan);
  const mentorObjectives = mentoring.flatMap(entry => (entry.objective ? [entry.objective] : []));
  const facts = await factsFor(ctx, [...plans, ...mentorPlans.values()], [...objectives, ...mentorObjectives], [...actions, ...mentoring.map(entry => entry.action)], extraPeople);
  const views: PlanView[] = [];
  for (const item of reached) {
    views.push(await planView(facts, item.row, item.role, objectives.filter(row => row.planId === item.row.id), actions.filter(row => row.planId === item.row.id)));
  }
  for (const plan of mentorPlans.values()) {
    const own = mentoring.filter(entry => entry.plan.id === plan.id);
    const served = new Map(own.flatMap(entry => (entry.objective ? [[entry.objective.id, entry.objective] as const] : [])));
    views.push(await planView(facts, plan, 'mentor', [...served.values()], own.map(entry => entry.action)));
  }
  return views;
}

/**
 * One Person's Development Plans as the viewer may read them: the active plan, the draft and the
 * past ones. `not_found` when the viewer is neither the Person, nor their manager today, nor
 * reaches a plan of theirs (HR with a Grant, a mentor).
 */
export const planFor = defineQuery('performance.planFor', async (ctx, input: { personId: Id }): Promise<PersonPlans> => {
  if (!ctx.can(PERFORMANCE_PARTICIPATE) && !ctx.can(PERFORMANCE_VIEW)) throw new HuvelaError('no_permission', { params: { permission: PERFORMANCE_PARTICIPATE }, message: 'performance: a Development Plan needs a performance Permission' });
  const viewer = await linkedPersonOf(ctx);
  const reached = await reachPlans(ctx, eq(p.personId, input.personId));
  const mentoring = await mentorActions(ctx, eq(a.personId, input.personId));
  const self = viewer !== null && viewer === input.personId && ctx.can(PERFORMANCE_PARTICIPATE);
  let manager = false;
  if (!self && viewer !== null && ctx.can(PERFORMANCE_PARTICIPATE)) {
    for (const relationship of await relationshipsInForce(ctx, input.personId)) {
      if (await managerPersonOf(ctx, relationship.relationshipId) === viewer) manager = true;
    }
  }
  if (!self && !manager && reached.length === 0 && mentoring.length === 0) throw notFound('performance_development_plan');
  const views = await viewsOf(ctx, reached, mentoring, [input.personId]);
  const lens: PlanLens = self ? 'person' : manager ? 'manager' : reached.length > 0 ? 'hr' : 'mentor';
  const active = views.find(view => view.state === 'active') ?? null;
  const draft = views.find(view => view.state === 'draft') ?? null;
  const past = views.filter(view => view.state === 'completed' || view.state === 'cancelled')
    .sort((left, right) => (right.closedOn ?? '').localeCompare(left.closedOn ?? '') || right.id.localeCompare(left.id));
  const names = await people(ctx).displayNames(ctx, { personIds: [input.personId], purpose: 'everyday' });
  const accounts = await linkedUsersOf(ctx, [input.personId]);
  return {
    person: { personId: input.personId, displayName: names.get(input.personId) ?? null, hasAccount: accounts.has(input.personId) },
    lens,
    active,
    draft,
    past,
    canDraft: (self && active === null && draft === null) || (manager && draft === null),
  };
});

/** The viewer's own plans (`planFor` about the viewer's Person); a viewer linked to no Person is refused. */
export const myPlan = defineQuery('performance.myPlan', async (ctx, _input: Record<string, never>): Promise<PersonPlans> => {
  const viewer = await linkedPersonOf(ctx);
  if (viewer === null) throw refuse('no_access', 'not_linked');
  return planFor(ctx, { personId: viewer });
});

export interface TeamPlanRow {
  readonly person: PlanPerson & { readonly hasAccount: boolean };
  /** The active plan, else the draft the viewer wrote; none: no plan yet. */
  readonly plan: {
    readonly id: Id;
    readonly title: string;
    readonly state: PlanState;
    readonly draftedBy: Drafter;
    readonly notSeenByPerson: boolean;
    readonly progress: Progress;
  } | null;
  /** A draft of the viewer's waits for the report's acceptance. */
  readonly awaitingAcceptance: boolean;
}

/** The Development Plans of the viewer's direct reports today, one row per report. */
export const teamPlans = defineQuery('performance.teamPlans', async (ctx, _input: Record<string, never>): Promise<TeamPlanRow[]> => {
  if (!ctx.can(PERFORMANCE_PARTICIPATE)) return [];
  const viewer = await linkedPersonOf(ctx);
  if (viewer === null) return [];
  const reports = await directReportsOf(ctx, viewer);
  const personIds = new Set<Id>();
  for (const relationshipId of reports) {
    const found = await people(ctx).employment(ctx, { relationshipId });
    if (found && found.personId !== viewer) personIds.add(found.personId);
  }
  if (personIds.size === 0) return [];
  const reached = (await reachPlans(ctx, inArray(p.personId, [...personIds]))).filter(item => item.role === 'manager' && (item.row.state === 'active' || item.row.state === 'draft'));
  const views = await viewsOf(ctx, reached, [], [...personIds]);
  const names = await people(ctx).displayNames(ctx, { personIds: [...personIds], purpose: 'everyday' });
  const accounts = await linkedUsersOf(ctx, [...personIds]);
  return [...personIds].map((personId) => {
    const own = views.filter(view => view.person.personId === personId);
    const plan = own.find(view => view.state === 'active') ?? own.find(view => view.state === 'draft') ?? null;
    return {
      person: { personId, displayName: names.get(personId) ?? null, hasAccount: accounts.has(personId) },
      plan: plan ? { id: plan.id, title: plan.title, state: plan.state, draftedBy: plan.draftedBy, notSeenByPerson: plan.notSeenByPerson, progress: plan.progress } : null,
      awaitingAcceptance: own.some(view => view.state === 'draft'),
    };
  }).sort((left, right) => (left.person.displayName ?? '').localeCompare(right.person.displayName ?? ''));
});

export interface DevelopmentOptions {
  readonly actionKinds: readonly { readonly key: string; readonly labelKey: string | null; readonly picker: string | null; readonly contributed: boolean }[];
  readonly referenceKinds: readonly { readonly key: string; readonly labelKey: string; readonly picker: string }[];
}

/** The action kinds (shipped, then contributed) and the objective reference kinds a plan may use. */
export const developmentOptions = defineQuery('performance.developmentOptions', async (_ctx, _input: Record<string, never>): Promise<DevelopmentOptions> => {
  return {
    actionKinds: [
      ...SHIPPED_ACTION_KINDS.map(key => ({ key, labelKey: null, picker: null, contributed: false })),
      ...developmentActionKinds().map(kind => ({ key: kind.key, labelKey: kind.labelKey, picker: kind.picker, contributed: true })),
    ],
    referenceKinds: objectiveReferenceKinds().map(kind => ({ key: kind.key, labelKey: kind.labelKey, picker: kind.picker })),
  };
});
