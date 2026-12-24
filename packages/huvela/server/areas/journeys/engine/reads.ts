/**
 * What the engine group shows:
 *
 * - `journey(ctx, { id })`: one Journey with its Phases, items (the Task each is, its owners, due
 *   day, state, Waiver, the state of its Journey Action, what a cancellation answered), Journey
 *   Roles, Reference Dates with the dates it opened with, and the resolution's explanations.
 * - `journeysOf(ctx, { personId })`: the Journeys of a Person's relationships (the Person Record
 *   tab "Journeys").
 * - `board(ctx, { kind?, legalEntityId? })`: the running Journeys as cards (progress, the Phase they
 *   are in, overdue Tasks by Journey Role), with the worklists: starting soon, leaving soon,
 *   proposed (to release), without a template, with an item whose applicability is unresolved.
 * - `myJourneys(ctx)`: the released Journeys the viewer is the subject of, and those where they hold
 *   a Journey Role (only their own Tasks of those).
 * - `teamJourneys(ctx)`: the released Journeys of the viewer's reports.
 * - `metrics(ctx, { kind?, from, until })`: operational figures only: opened, completed and
 *   cancelled in the period, running now, overdue Tasks now, and the average days to complete.
 * - `holdings(ctx, { relationshipId, date })`: everything a relationship holds, from every
 *   registered Holdings source, with the action each proposes; a source that fails says so.
 *
 * HR's reads go through the access module under `huvela.journeys.view` (the Journey's Person,
 * relationship and Legal Entity are on its row), and a Journey whose `employment` fields the viewer
 * may not read is not shown. "My journeys" reads under the self rule only; "Team journeys" under
 * the reporting-line rule of `huvela.team.use`. A `proposed` Journey is shown only to HR.
 */
import type { PermissionCode } from '@imans/app-kit';
import { type SQL, and, eq, getTableColumns, inArray, isNull, lt, ne } from 'drizzle-orm';
import { linkedPersonOf, population, readWithAccess } from '../../../kernel/access';
import { HuvelaError } from '../../../kernel/errors';
import { type OperationContext, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import { taskPage } from '../../../kernel/tasks';
import { type Instant, LocalDate } from '../../../kernel/time';
import {
  type Applicability, type ItemClass, type ItemOrigin, type ItemTaskState, type JourneyKind, type JourneyState, type Phase, type ReversalOutcome, SUBJECT_ROLE,
  type TriggerKind, type WaiverClass, primaryReference,
} from './domain/model';
import type { ItemExplanation, TemplateExplanation } from './resolve';
import type { ItemRow, JourneyRow } from './journeys';
import {
  JOURNEYS_CONFIGURE, JOURNEYS_MANAGE, JOURNEYS_VIEW, JOURNEYS_WAIVE, SELF_USE, TEAM_USE, journeyKind, journeyPage, journeysToday, noPermission, notFound,
} from './kinds';
import { type Holding, type JourneyActionStatus, journeyAction, registeredHoldingsSources } from './ports';
import { readableAbout } from './resolution';
import { journeysJourney, journeysJourneyItem, journeysJourneyRole } from './schema';
import type { ChosenTemplate } from './snapshot';

const RUNNING: readonly JourneyState[] = ['proposed', 'open', 'cancelling'];
const RELEASED: readonly JourneyState[] = ['open', 'cancelling', 'completed'];
/** How far ahead the board's "starting soon" and "leaving soon" look, in days. */
export const SOON_DAYS = 14;
const LIMIT = 300;

const anchors = { person: journeysJourney.personId, relationship: journeysJourney.relationshipId, legalEntity: journeysJourney.legalEntityId };

/** The Journeys the viewer may read under a capability, whole (a Journey whose fields are hidden is left out). */
async function visibleJourneys(ctx: OperationContext, input: { capability: PermissionCode; where: readonly SQL[]; selfOnly?: boolean }): Promise<JourneyRow[]> {
  const rows = await readWithAccess(ctx, {
    capability: input.capability,
    subjectKind: journeyKind,
    subject: anchors,
    tables: journeysJourney,
    ...(input.selfOnly ? { selfOnly: true } : {}),
    query: ({ where, select }) => ctx.tx.select({ ...getTableColumns(journeysJourney), ...select }).from(journeysJourney)
      .where(and(eq(journeysJourney.organizationId, ctx.organization.id), where, ...input.where))
      .orderBy(journeysJourney.openedAt)
      .limit(LIMIT),
  });
  return rows.filter(row => row.accessHidden.length === 0).map(row => row as unknown as JourneyRow);
}

async function itemsFor(ctx: OperationContext, journeyIds: readonly Id[]): Promise<ItemRow[]> {
  if (journeyIds.length === 0) return [];
  return ctx.tx.select().from(journeysJourneyItem)
    .where(and(eq(journeysJourneyItem.organizationId, ctx.organization.id), inArray(journeysJourneyItem.journeyId, [...journeyIds])));
}

async function rolesFor(ctx: OperationContext, journeyIds: readonly Id[]) {
  if (journeyIds.length === 0) return [];
  return ctx.tx.select().from(journeysJourneyRole)
    .where(and(eq(journeysJourneyRole.organizationId, ctx.organization.id), inArray(journeysJourneyRole.journeyId, [...journeyIds]), isNull(journeysJourneyRole.endedAt)));
}

async function namesOf(ctx: OperationContext, personIds: readonly (Id | null)[]): Promise<ReadonlyMap<Id, string>> {
  const ids = [...new Set(personIds.filter((id): id is Id => id !== null))];
  if (ids.length === 0) return new Map();
  return people(ctx).displayNames(ctx, { personIds: ids, purpose: 'everyday' });
}

const isOverdue = (item: ItemRow, today: LocalDate) => item.taskState === 'open' && item.dueOn !== null && LocalDate.compare(item.dueOn, today) < 0;

export interface Progress {
  readonly done: number;
  /** Waived and cancelled Tasks do not count. */
  readonly total: number;
  readonly overdue: number;
}

function progressOf(items: readonly ItemRow[], today: LocalDate): Progress {
  const counted = items.filter(item => item.taskState === 'open' || item.taskState === 'done');
  return { done: counted.filter(item => item.taskState === 'done').length, total: counted.length, overdue: items.filter(item => isOverdue(item, today)).length };
}

/** The first Phase, in the run's order, that still has an open Task; the last one when none has. */
function currentPhase(row: JourneyRow, items: readonly ItemRow[]): Phase | null {
  const phases = row.snapshot.phases;
  return phases.find(phase => items.some(item => item.phase === phase.key && item.taskState === 'open')) ?? phases.at(-1) ?? null;
}

export interface OwnerName {
  readonly personId: Id | null;
  readonly name: string | null;
}

export interface JourneyItemView {
  readonly key: string;
  readonly title: string;
  readonly titleKey: string | null;
  readonly phase: string;
  readonly class: ItemClass;
  readonly required: boolean;
  readonly origin: ItemOrigin;
  readonly applicability: Applicability;
  readonly waiver: string;
  readonly taskId: Id;
  readonly taskState: ItemTaskState;
  readonly dueOn: LocalDate | null;
  /** The first due day it had, when it moved. */
  readonly originalDueOn: LocalDate | null;
  readonly overdue: boolean;
  readonly owners: readonly OwnerName[];
  readonly ownerRole: string | null;
  readonly dependsOn: readonly string[];
  readonly actionKey: string | null;
  /** The Journey Action's own state; `unsupported` when nobody provides it here. */
  readonly actionStatus: JourneyActionStatus | 'unsupported' | null;
  readonly reversalOutcome: ReversalOutcome | null;
  readonly waiverReasonClass: WaiverClass | null;
  readonly waiverNote: string | null;
  readonly aboutItem: string | null;
  readonly followUpOn: LocalDate | null;
  /** The viewer is one of its owners. */
  readonly mine: boolean;
  /** The Task's own page, where its owner completes it. */
  readonly link: string;
}

export interface JourneyRoleView {
  readonly role: string;
  readonly personId: Id;
  readonly name: string | null;
  readonly boundAt: Instant;
}

export interface JourneyView {
  readonly id: Id;
  readonly kind: JourneyKind;
  readonly state: JourneyState;
  readonly personId: Id;
  readonly personName: string | null;
  readonly relationshipId: Id;
  readonly legalEntityId: Id;
  readonly trigger: { readonly kind: TriggerKind; readonly ref: string };
  readonly template: ChosenTemplate | null;
  readonly needsTemplate: boolean;
  readonly pack: { readonly code: string; readonly release: string };
  readonly referenceDates: Readonly<Record<string, LocalDate>>;
  readonly originalReferenceDates: Readonly<Record<string, LocalDate>>;
  readonly primaryReference: string;
  readonly phases: readonly Phase[];
  readonly items: readonly JourneyItemView[];
  readonly roles: readonly JourneyRoleView[];
  readonly explanations: { readonly templates: readonly TemplateExplanation[]; readonly items: readonly ItemExplanation[] };
  readonly progress: Progress;
  readonly openedAt: Instant;
  readonly releasedAt: Instant | null;
  readonly completedAt: Instant | null;
  readonly cancelledAt: Instant | null;
  readonly cancelReason: string | null;
  /** What the viewer may do here. */
  readonly may: { readonly manage: boolean; readonly waive: boolean };
  readonly version: number;
}

async function actionStatusOf(ctx: OperationContext, item: ItemRow): Promise<JourneyItemView['actionStatus']> {
  if (!item.actionKey) return null;
  const action = journeyAction(item.actionKey);
  if (!action) return 'unsupported';
  if (!item.actionRef) return null;
  return action.status(ctx, item.actionRef);
}

async function itemViews(ctx: OperationContext, row: JourneyRow, items: readonly ItemRow[], me: { personId: Id | null; userId: string | null }): Promise<JourneyItemView[]> {
  const today = journeysToday(ctx);
  const names = await namesOf(ctx, items.flatMap(item => item.owners.map(owner => owner.personId)));
  const resolved = new Map(row.snapshot.items.map(item => [item.key, item]));
  const unsupported = new Set(row.snapshot.items.filter(item => !item.actionSupported && item.completion.kind === 'action').map(item => item.key));
  const order = new Map(row.snapshot.phases.map((phase, index) => [phase.key, index]));
  const sorted = [...items].sort((a, b) => (order.get(a.phase) ?? 99) - (order.get(b.phase) ?? 99) || (a.dueOn ?? '9999').localeCompare(b.dueOn ?? '9999'));
  const views: JourneyItemView[] = [];
  for (const item of sorted) {
    const plan = resolved.get(item.key);
    views.push({
      key: item.key,
      title: item.title,
      titleKey: item.titleKey,
      phase: item.phase,
      class: item.itemClass,
      required: item.required,
      origin: item.origin,
      applicability: item.applicability,
      waiver: item.waiver,
      taskId: item.taskId,
      taskState: item.taskState,
      dueOn: item.dueOn,
      originalDueOn: item.originalDueOn !== item.dueOn ? item.originalDueOn : null,
      overdue: row.state === 'open' && isOverdue(item, today),
      owners: item.owners.map(owner => ({ personId: owner.personId, name: owner.personId ? names.get(owner.personId) ?? null : null })),
      ownerRole: item.ownerRole,
      dependsOn: plan?.dependsOn ?? [],
      actionKey: item.actionKey ?? (unsupported.has(item.key) && plan?.completion.kind === 'action' ? plan.completion.action : null),
      actionStatus: unsupported.has(item.key) ? 'unsupported' : await actionStatusOf(ctx, item),
      reversalOutcome: item.reversalOutcome,
      waiverReasonClass: item.waiverReasonClass,
      waiverNote: item.waiverNote,
      aboutItem: item.aboutItem,
      followUpOn: item.followUpOn,
      mine: item.owners.some(owner => (me.personId !== null && owner.personId === me.personId) || (me.userId !== null && owner.userId === me.userId)),
      link: taskPage(item.taskId),
    });
  }
  return views;
}

const viewerOf = async (ctx: OperationContext) => ({ personId: await linkedPersonOf(ctx), userId: ctx.actor.kind === 'user' ? ctx.actor.userId : null });

async function viewOf(ctx: OperationContext, row: JourneyRow): Promise<JourneyView> {
  const items = await itemsFor(ctx, [row.id]);
  const roles = await rolesFor(ctx, [row.id]);
  const names = await namesOf(ctx, [row.personId, ...roles.map(role => role.holderPersonId)]);
  return {
    id: row.id,
    kind: row.kind,
    state: row.state,
    personId: row.personId,
    personName: names.get(row.personId) ?? null,
    relationshipId: row.relationshipId,
    legalEntityId: row.legalEntityId,
    trigger: { kind: row.triggerKind, ref: row.triggerRef },
    template: row.snapshot.template,
    needsTemplate: row.needsTemplate,
    pack: { code: row.packCode, release: row.packRelease },
    referenceDates: row.referenceDates,
    originalReferenceDates: row.originalReferenceDates,
    primaryReference: primaryReference(row.kind),
    phases: row.snapshot.phases,
    items: await itemViews(ctx, row, items, await viewerOf(ctx)),
    roles: roles.map(role => ({ role: role.role, personId: role.holderPersonId, name: names.get(role.holderPersonId) ?? null, boundAt: role.boundAt })),
    explanations: row.snapshot.explanations,
    progress: progressOf(items, journeysToday(ctx)),
    openedAt: row.openedAt,
    releasedAt: row.releasedAt,
    completedAt: row.completedAt,
    cancelledAt: row.cancelledAt,
    cancelReason: row.cancelReason,
    may: { manage: ctx.can(JOURNEYS_MANAGE), waive: ctx.can(JOURNEYS_WAIVE) },
    version: row.version,
  };
}

function requireView(ctx: OperationContext): void {
  if (!ctx.can(JOURNEYS_VIEW)) throw noPermission(JOURNEYS_VIEW);
}

export const journey = defineQuery('journeys.journey', async (ctx, input: { id: Id }): Promise<JourneyView> => {
  requireView(ctx);
  const [row] = await visibleJourneys(ctx, { capability: JOURNEYS_VIEW, where: [eq(journeysJourney.id, input.id)] });
  if (!row) throw notFound('journey');
  return viewOf(ctx, row);
});

/** A Journey in a list: who, what kind, where it stands. */
export interface JourneyCard {
  readonly id: Id;
  readonly kind: JourneyKind;
  readonly state: JourneyState;
  readonly personId: Id;
  readonly personName: string | null;
  readonly relationshipId: Id;
  readonly legalEntityId: Id;
  readonly templateName: string | null;
  /** The primary Reference Date (the start date, the last day worked, the effective date). */
  readonly referenceDate: LocalDate | null;
  readonly phase: Phase | null;
  readonly progress: Progress;
  /** Overdue open Tasks by the Journey Role that owns them (`null`: an owner rule, not a role). */
  readonly overdueByRole: readonly { readonly role: string | null; readonly count: number }[];
  readonly needsTemplate: boolean;
  readonly unresolved: number;
  readonly link: string;
}

function cardOf(row: JourneyRow, items: readonly ItemRow[], names: ReadonlyMap<Id, string>, today: LocalDate): JourneyCard {
  const overdue = new Map<string | null, number>();
  for (const item of items) if (isOverdue(item, today)) overdue.set(item.ownerRole, (overdue.get(item.ownerRole) ?? 0) + 1);
  return {
    id: row.id,
    kind: row.kind,
    state: row.state,
    personId: row.personId,
    personName: names.get(row.personId) ?? null,
    relationshipId: row.relationshipId,
    legalEntityId: row.legalEntityId,
    templateName: row.snapshot.template?.name ?? null,
    referenceDate: row.referenceDates[primaryReference(row.kind)] ?? null,
    phase: currentPhase(row, items),
    progress: progressOf(items, today),
    overdueByRole: [...overdue.entries()].map(([role, count]) => ({ role, count })),
    needsTemplate: row.needsTemplate,
    unresolved: items.filter(item => item.applicability === 'unresolved' && item.taskState === 'open').length,
    link: journeyPage(row.id),
  };
}

async function cardsOf(ctx: OperationContext, rows: readonly JourneyRow[]): Promise<JourneyCard[]> {
  const items = await itemsFor(ctx, rows.map(row => row.id));
  const names = await namesOf(ctx, rows.map(row => row.personId));
  const today = journeysToday(ctx);
  return rows.map(row => cardOf(row, items.filter(item => item.journeyId === row.id), names, today));
}

export const journeysOf = defineQuery('journeys.journeysOf', async (ctx, input: { personId: Id }): Promise<JourneyCard[]> => {
  requireView(ctx);
  const rows = await visibleJourneys(ctx, { capability: JOURNEYS_VIEW, where: [eq(journeysJourney.personId, input.personId)] });
  return (await cardsOf(ctx, rows)).reverse();
});

export interface BoardFilters {
  readonly kind?: JourneyKind | null;
  readonly legalEntityId?: Id | null;
}

export interface Board {
  readonly cards: readonly JourneyCard[];
  readonly worklists: {
    /** Onboardings (and hirings) whose start date is within the next fortnight. */
    readonly startingSoon: readonly Id[];
    /** Offboardings whose last day worked is within the next fortnight. */
    readonly leavingSoon: readonly Id[];
    /** Proposed Journeys waiting to be released. */
    readonly proposed: readonly Id[];
    /** Runs no template matched: the Pack Block alone. */
    readonly needsTemplate: readonly Id[];
    /** Runs with an item whose applicability HR must resolve. */
    readonly unresolved: readonly Id[];
  };
  readonly today: LocalDate;
}

const within = (date: LocalDate | null, today: LocalDate) => date !== null && LocalDate.compare(date, today) >= 0 && LocalDate.daysBetween(today, date) <= SOON_DAYS;

export const board = defineQuery('journeys.board', async (ctx, input: BoardFilters): Promise<Board> => {
  requireView(ctx);
  const rows = await visibleJourneys(ctx, {
    capability: JOURNEYS_VIEW,
    where: [
      inArray(journeysJourney.state, [...RUNNING]),
      ...(input.kind ? [eq(journeysJourney.kind, input.kind)] : []),
      ...(input.legalEntityId ? [eq(journeysJourney.legalEntityId, input.legalEntityId)] : []),
    ],
  });
  const cards = await cardsOf(ctx, rows);
  const today = journeysToday(ctx);
  const ids = (test: (card: JourneyCard) => boolean) => cards.filter(test).map(card => card.id);
  return {
    cards,
    worklists: {
      startingSoon: ids(card => (card.kind === 'onboarding' || card.kind === 'hiring') && within(card.referenceDate, today)),
      leavingSoon: ids(card => card.kind === 'offboarding' && within(card.referenceDate, today)),
      proposed: ids(card => card.state === 'proposed'),
      needsTemplate: ids(card => card.needsTemplate),
      unresolved: ids(card => card.unresolved > 0),
    },
    today,
  };
});

/** A Journey as its subject or a role holder sees it. */
export interface MyJourney {
  readonly id: Id;
  readonly kind: JourneyKind;
  readonly state: JourneyState;
  /** `subject`, or the Journey Role the viewer holds. */
  readonly as: string;
  readonly personName: string | null;
  readonly referenceDate: LocalDate | null;
  readonly phases: readonly Phase[];
  /** The subject sees the whole plan; a role holder their own Tasks. */
  readonly items: readonly JourneyItemView[];
  readonly progress: Progress;
}

export interface MyJourneys {
  /** `false` when the user is linked to no Person. */
  readonly linked: boolean;
  readonly journeys: readonly MyJourney[];
}

export const myJourneys = defineQuery('journeys.myJourneys', async (ctx, _input: Record<string, never>): Promise<MyJourneys> => {
  if (!ctx.can(SELF_USE)) throw noPermission(SELF_USE);
  const me = await viewerOf(ctx);
  if (me.personId === null) return { linked: false, journeys: [] };
  const own = await visibleJourneys(ctx, {
    capability: SELF_USE, selfOnly: true, where: [eq(journeysJourney.personId, me.personId), inArray(journeysJourney.state, [...RELEASED])],
  }).catch((error: unknown) => {
    // A pre-hire is not yet a worker: their own plan opens with the hiring group's participation (ADR 0081).
    if (error instanceof HuvelaError && error.code === 'no_access') return [];
    throw error;
  });
  const held = await ctx.tx.select({ journeyId: journeysJourneyRole.journeyId, role: journeysJourneyRole.role }).from(journeysJourneyRole)
    .where(and(eq(journeysJourneyRole.organizationId, ctx.organization.id), eq(journeysJourneyRole.holderPersonId, me.personId), isNull(journeysJourneyRole.endedAt)));
  const heldRows = held.length === 0
    ? []
    : await ctx.tx.select().from(journeysJourney)
        .where(and(eq(journeysJourney.organizationId, ctx.organization.id), inArray(journeysJourney.id, held.map(item => item.journeyId)), inArray(journeysJourney.state, ['open', 'cancelling']), ne(journeysJourney.personId, me.personId)));
  const rows = [...own, ...heldRows];
  const items = await itemsFor(ctx, rows.map(row => row.id));
  const names = await namesOf(ctx, rows.map(row => row.personId));
  const today = journeysToday(ctx);
  const journeys: MyJourney[] = [];
  for (const row of rows) {
    const mine = items.filter(item => item.journeyId === row.id);
    const views = await itemViews(ctx, row, mine, me);
    const subject = row.personId === me.personId;
    journeys.push({
      id: row.id,
      kind: row.kind,
      state: row.state,
      as: subject ? SUBJECT_ROLE : held.find(item => item.journeyId === row.id)?.role ?? SUBJECT_ROLE,
      personName: names.get(row.personId) ?? null,
      referenceDate: row.referenceDates[primaryReference(row.kind)] ?? null,
      phases: row.snapshot.phases,
      items: subject ? views : views.filter(view => view.mine),
      progress: progressOf(mine, today),
    });
  }
  return { linked: true, journeys };
});

export const teamJourneys = defineQuery('journeys.teamJourneys', async (ctx, _input: Record<string, never>): Promise<JourneyCard[]> => {
  if (!ctx.can(TEAM_USE)) throw noPermission(TEAM_USE);
  const me = await linkedPersonOf(ctx);
  if (me === null) return [];
  const rows = await visibleJourneys(ctx, { capability: TEAM_USE, where: [inArray(journeysJourney.state, ['open', 'cancelling']), ne(journeysJourney.personId, me)] });
  return cardsOf(ctx, rows);
});

export interface MetricsInput {
  readonly kind?: JourneyKind | null;
  readonly from: LocalDate;
  readonly until: LocalDate;
}

/** Operational figures only: no score, no survey. */
export interface JourneyMetrics {
  readonly from: LocalDate;
  readonly until: LocalDate;
  readonly opened: number;
  readonly completed: number;
  readonly cancelled: number;
  readonly running: number;
  readonly overdueTasks: number;
  /** Average calendar days from opening to completion of those completed in the period. */
  readonly averageDaysToComplete: number | null;
}

/** The start of a UTC day, in milliseconds. */
const startOf = (date: LocalDate) => Date.parse(`${date}T00:00:00Z`);

export const metrics = defineQuery('journeys.metrics', async (ctx, input: MetricsInput): Promise<JourneyMetrics> => {
  requireView(ctx);
  const visible = await population(ctx, { capability: JOURNEYS_VIEW, subject: anchors });
  const from = startOf(input.from);
  const until = startOf(LocalDate.addDays(input.until, 1));
  const rows = await ctx.tx.select({
    id: journeysJourney.id, state: journeysJourney.state, openedAt: journeysJourney.openedAt, completedAt: journeysJourney.completedAt, cancelledAt: journeysJourney.cancelledAt,
  }).from(journeysJourney)
    .where(and(eq(journeysJourney.organizationId, ctx.organization.id), visible, ne(journeysJourney.state, 'proposed'), ...(input.kind ? [eq(journeysJourney.kind, input.kind)] : [])));
  const inPeriod = (at: Instant | null) => at !== null && Date.parse(at) >= from && Date.parse(at) < until;
  const completed = rows.filter(row => inPeriod(row.completedAt));
  const running = rows.filter(row => row.state === 'open' || row.state === 'cancelling');
  const today = journeysToday(ctx);
  const overdue = running.length === 0
    ? []
    : await ctx.tx.select({ id: journeysJourneyItem.id }).from(journeysJourneyItem)
        .where(and(
          eq(journeysJourneyItem.organizationId, ctx.organization.id),
          inArray(journeysJourneyItem.journeyId, running.map(row => row.id)),
          eq(journeysJourneyItem.taskState, 'open'),
          lt(journeysJourneyItem.dueOn, today),
        ));
  const days = completed.map(row => (Date.parse(row.completedAt!) - Date.parse(row.openedAt)) / 86_400_000);
  return {
    from: input.from,
    until: input.until,
    opened: rows.filter(row => inPeriod(row.openedAt)).length,
    completed: completed.length,
    cancelled: rows.filter(row => inPeriod(row.cancelledAt)).length,
    running: running.length,
    overdueTasks: overdue.length,
    averageDaysToComplete: days.length === 0 ? null : Math.round((days.reduce((sum, value) => sum + value, 0) / days.length) * 10) / 10,
  };
});

export interface HoldingsView {
  readonly relationshipId: Id;
  readonly date: LocalDate;
  readonly holdings: readonly (Holding & { readonly source: string })[];
  /** Each registered source, and whether it answered. */
  readonly sources: readonly { readonly kind: string; readonly owner: string; readonly answered: boolean }[];
}

export const holdings = defineQuery('journeys.holdings', async (ctx, input: { relationshipId: Id; date: LocalDate }): Promise<HoldingsView> => {
  if (!ctx.can(JOURNEYS_VIEW) && !ctx.can(JOURNEYS_CONFIGURE)) throw noPermission(JOURNEYS_VIEW);
  const employment = await people(ctx).employment(ctx, { relationshipId: input.relationshipId });
  if (!employment) throw notFound('employment_relationship');
  await readableAbout(ctx, JOURNEYS_VIEW, employment);
  const found: (Holding & { source: string })[] = [];
  const sources: { kind: string; owner: string; answered: boolean }[] = [];
  for (const source of registeredHoldingsSources()) {
    try {
      const listed = await source.find(ctx, { relationshipId: input.relationshipId, date: input.date });
      found.push(...listed.map(holding => ({ ...holding, source: source.kind })));
      sources.push({ kind: source.kind, owner: source.owner, answered: true });
    }
    catch {
      sources.push({ kind: source.kind, owner: source.owner, answered: false });
    }
  }
  return { relationshipId: input.relationshipId, date: input.date, holdings: found, sources };
});

/** How many running Journeys of a kind have their primary Reference Date in the next `days` days from `from`, for the Home cards. */
export async function dueWithin(ctx: OperationContext, input: { kind: JourneyKind; from: LocalDate; days: number }): Promise<number> {
  const visible = await population(ctx, { capability: JOURNEYS_VIEW, subject: anchors });
  const rows = await ctx.tx.select({ referenceDates: journeysJourney.referenceDates }).from(journeysJourney)
    .where(and(eq(journeysJourney.organizationId, ctx.organization.id), visible, eq(journeysJourney.kind, input.kind), inArray(journeysJourney.state, [...RUNNING])));
  return rows.filter((row) => {
    const date = row.referenceDates[primaryReference(input.kind)] ?? null;
    return date !== null && LocalDate.compare(date, input.from) >= 0 && LocalDate.daysBetween(input.from, date) < input.days;
  }).length;
}
