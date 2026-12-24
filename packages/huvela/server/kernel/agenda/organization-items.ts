/**
 * Organization items (ADR 0033): what the personnel department enters itself at a Legal Entity, such
 * as "send the inputs to the external accountant by the 5th business day" or a one-off task. One-off
 * on a date, or recurring every month or once a year by a calendar-kernel deadline rule evaluated
 * from the first day of each period on the Legal Entity's (or Establishment's) calendar. An item may
 * name its own responsible; otherwise its family's cell of the Responsibility Matrix answers. Its
 * completion is a mark in the agenda, like an item of a non-authoritative source.
 *
 * Their routes need `huvela.agenda.manage`; removing an item keeps the row and its marks.
 */
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { recordAuditEvent } from '../audit';
import { type Calendar, type DeadlineRule, calendarOfEstablishment, calendarOfLegalEntity, deadline } from '../calendar';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../http';
import { type Id, newId } from '../ids';
import { getEstablishment, getLegalEntity } from '../structure';
import { LocalDate } from '../time';
import { ensureDigest } from './digest-schedule';
import {
  type Holder, type OrganizationSchedule, activeOn, holderProblem, inWindow, occurrenceKey, periodsFor, recurrenceOf, scheduleProblem,
} from './domain/agenda';
import { ORGANIZATION_FAMILY, isKnownFamily } from './families';
import { AGENDA_MANAGE, AGENDA_VIEW, actorUserId, agendaOrganizationItemKind, notFound, refuse, requirePermission } from './kinds';
import type { AgendaItem, ItemKind, SourceQuery } from './ports';
import { agendaOrganizationItem } from './schema';

type ItemRow = typeof agendaOrganizationItem.$inferSelect;

/** The source code Organization items are reported under. */
export const ORGANIZATION_SOURCE = 'agenda.organization';

export interface OrganizationItemInput {
  /** Send to change an item; leave out to create one (with an idempotency key). */
  readonly id?: Id | null;
  readonly legalEntityId: Id;
  readonly establishmentId?: Id | null;
  readonly title: string;
  /** A family a source declares, or `organization`. */
  readonly family?: string | null;
  readonly kind: ItemKind;
  readonly schedule: OrganizationSchedule;
  readonly responsible?: Holder | null;
  readonly activeFrom: LocalDate;
  readonly activeTo?: LocalDate | null;
  readonly note?: string | null;
}

export interface OrganizationItemView {
  readonly id: Id;
  readonly legalEntityId: Id;
  readonly establishmentId: Id | null;
  readonly title: string;
  readonly family: string;
  readonly kind: ItemKind;
  readonly schedule: OrganizationSchedule;
  readonly responsible: Holder | null;
  readonly activeFrom: LocalDate;
  readonly activeTo: LocalDate | null;
  readonly note: string | null;
  readonly state: ItemRow['state'];
  readonly version: number;
}

const view = (row: ItemRow): OrganizationItemView => ({
  id: row.id,
  legalEntityId: row.legalEntityId,
  establishmentId: row.establishmentId,
  title: row.title,
  family: row.family,
  kind: row.kind,
  schedule: row.schedule,
  responsible: row.responsible ?? null,
  activeFrom: row.activeFrom,
  activeTo: row.activeTo,
  note: row.note,
  state: row.state,
  version: row.version,
});

async function findItem(ctx: OperationContext, id: Id, lock = false): Promise<ItemRow> {
  const query = ctx.tx.select().from(agendaOrganizationItem)
    .where(and(eq(agendaOrganizationItem.organizationId, ctx.organization.id), eq(agendaOrganizationItem.id, id)));
  const [row] = await (lock ? query.for('update') : query);
  if (!row) throw notFound('agenda_organization_item');
  return row;
}

/** The calendar an item's rule is evaluated on: its Establishment's, else its Legal Entity's. */
async function calendarOfItem(ctx: OperationContext, item: { legalEntityId: Id; establishmentId: Id | null }): Promise<Calendar> {
  return item.establishmentId
    ? calendarOfEstablishment(ctx, { establishmentId: item.establishmentId })
    : calendarOfLegalEntity(ctx, { legalEntityId: item.legalEntityId });
}

/**
 * The day a recurring rule counts from: the first day of the period, except for a `relative` rule,
 * which counts from the day before, so that "5 business days after" is the 5th business day of the
 * month and "0 calendar days after" its first day.
 */
const ruleAnchor = (rule: DeadlineRule, periodStart: LocalDate) => (rule.kind === 'relative' ? LocalDate.addDays(periodStart, -1) : periodStart);

/** Checks the input and returns the values to store; the rule is checked by evaluating it once. */
async function checked(ctx: CommandContext, input: OrganizationItemInput) {
  const title = input.title.trim();
  if (title === '' || title.length > 200) throw refuse('invalid_input', 'title_required', 'title');
  const family = input.family?.trim() || ORGANIZATION_FAMILY;
  if (!isKnownFamily(family)) throw refuse('invalid_input', 'unknown_family', 'family', { family });
  const scheduleIssue = scheduleProblem(input.schedule);
  if (scheduleIssue) throw refuse('invalid_input', scheduleIssue, 'schedule.month');
  const activeTo = input.activeTo ?? null;
  if (activeTo !== null && activeTo < input.activeFrom) throw refuse('invalid_input', 'active_range_reversed', 'activeTo');
  const responsible = input.responsible ?? null;
  if (responsible) {
    const holderIssue = holderProblem(responsible);
    if (holderIssue) throw refuse('invalid_input', holderIssue, 'responsible');
  }
  const entity = await getLegalEntity(ctx, { id: input.legalEntityId });
  const establishmentId = input.establishmentId ?? null;
  if (establishmentId) {
    const establishment = await getEstablishment(ctx, { id: establishmentId });
    if (establishment.legalEntityId !== entity.id) throw refuse('invalid_input', 'establishment_of_other_entity', 'establishmentId');
  }
  if (input.schedule.kind === 'once') {
    if (!activeOn({ from: input.activeFrom, to: activeTo }, input.schedule.date)) throw refuse('invalid_input', 'date_outside_active_range', 'schedule.date');
  }
  else {
    // Evaluating the rule once refuses a rule the calendar cannot evaluate, naming what is wrong.
    const calendar = await calendarOfItem(ctx, { legalEntityId: entity.id, establishmentId });
    await deadline(ctx, { calendar, rule: input.schedule.rule, anchor: ruleAnchor(input.schedule.rule, LocalDate.startOfMonth(input.activeFrom)) });
  }
  return {
    legalEntityId: entity.id,
    establishmentId,
    title,
    family,
    kind: input.kind,
    schedule: input.schedule,
    responsible,
    activeFrom: input.activeFrom,
    activeTo,
    note: input.note?.trim() || null,
  };
}

/**
 * Creates an Organization item, or changes one (send its `version` as the expected version).
 * Refuses an empty title, a family no source declares, a reversed active range, a one-off date
 * outside it, an Establishment of another Legal Entity and a rule the calendar cannot evaluate.
 * Audit actions `agenda.organization_item.created` and `.changed`.
 */
export const saveOrganizationItem = defineCommand('agenda.saveOrganizationItem', async (ctx, input: OrganizationItemInput): Promise<OrganizationItemView> => {
  const values = await checked(ctx, input);
  let row: ItemRow;
  if (input.id) {
    const existing = await findItem(ctx, input.id, true);
    ctx.expectVersion(existing.version);
    if (existing.state === 'removed') throw refuse('domain_rule_violated', 'item_removed');
    [row] = await ctx.tx.update(agendaOrganizationItem)
      .set({ ...values, version: sql`${agendaOrganizationItem.version} + 1` })
      .where(eq(agendaOrganizationItem.id, existing.id))
      .returning() as [ItemRow];
    await recordAuditEvent(ctx, {
      action: 'agenda.organization_item.changed',
      subject: { kind: agendaOrganizationItemKind, id: row.id, legalEntityId: row.legalEntityId },
      changes: [{
        table: agendaOrganizationItem,
        id: row.id,
        fields: [
          { column: agendaOrganizationItem.title, from: existing.title, to: row.title },
          { column: agendaOrganizationItem.family, from: existing.family, to: row.family },
          agendaOrganizationItem.schedule,
          agendaOrganizationItem.responsible,
          { column: agendaOrganizationItem.activeFrom, from: existing.activeFrom, to: row.activeFrom },
          { column: agendaOrganizationItem.activeTo, from: existing.activeTo, to: row.activeTo },
        ],
      }],
    });
  }
  else {
    [row] = await ctx.tx.insert(agendaOrganizationItem).values({
      id: newId(),
      organizationId: ctx.organization.id,
      ...values,
      state: 'active',
      createdBy: actorUserId(ctx),
    }).returning() as [ItemRow];
    await recordAuditEvent(ctx, {
      action: 'agenda.organization_item.created',
      subject: { kind: agendaOrganizationItemKind, id: row.id, legalEntityId: row.legalEntityId },
      changes: [{
        table: agendaOrganizationItem,
        id: row.id,
        fields: [
          { column: agendaOrganizationItem.title, to: row.title },
          { column: agendaOrganizationItem.family, to: row.family },
          { column: agendaOrganizationItem.kind, to: row.kind },
          agendaOrganizationItem.schedule,
          agendaOrganizationItem.responsible,
          { column: agendaOrganizationItem.activeFrom, to: row.activeFrom },
        ],
      }],
    });
  }
  await ensureDigest(ctx, row.legalEntityId);
  return view(row);
});

/**
 * Removes an Organization item: it stops appearing from now on; its row and marks stay. Send its
 * `version` as the expected version. Audit action `agenda.organization_item.removed`.
 */
export const removeOrganizationItem = defineCommand('agenda.removeOrganizationItem', async (ctx, input: { id: Id; reason?: string | null }): Promise<OrganizationItemView> => {
  const existing = await findItem(ctx, input.id, true);
  ctx.expectVersion(existing.version);
  if (existing.state === 'removed') return view(existing);
  const [row] = await ctx.tx.update(agendaOrganizationItem)
    .set({ state: 'removed', removedAt: ctx.clock.now(), removedBy: actorUserId(ctx), version: sql`${agendaOrganizationItem.version} + 1` })
    .where(eq(agendaOrganizationItem.id, existing.id))
    .returning() as [ItemRow];
  await recordAuditEvent(ctx, {
    action: 'agenda.organization_item.removed',
    subject: { kind: agendaOrganizationItemKind, id: row.id, legalEntityId: row.legalEntityId },
    reason: input.reason?.trim() || undefined,
    changes: [{ table: agendaOrganizationItem, id: row.id, fields: [{ column: agendaOrganizationItem.state, from: 'active', to: 'removed' }] }],
  });
  return view(row);
});

/** The Organization items of the Settings page, active ones first, optionally of one Legal Entity. */
export const organizationItems = defineQuery('agenda.organizationItems', async (ctx, input: { legalEntityId?: Id | null; includeRemoved?: boolean }): Promise<OrganizationItemView[]> => {
  if (!ctx.can(AGENDA_MANAGE)) requirePermission(ctx, AGENDA_VIEW);
  const rows = await ctx.tx.select().from(agendaOrganizationItem)
    .where(and(
      eq(agendaOrganizationItem.organizationId, ctx.organization.id),
      ...(input.legalEntityId ? [eq(agendaOrganizationItem.legalEntityId, input.legalEntityId)] : []),
      ...(input.includeRemoved ? [] : [eq(agendaOrganizationItem.state, 'active' as const)]),
    ))
    .orderBy(asc(agendaOrganizationItem.state), asc(agendaOrganizationItem.title), asc(agendaOrganizationItem.id));
  return rows.map(view);
});

/** One occurrence of an Organization item in a window, with the responsible the item names. */
export interface OrganizationOccurrence {
  readonly item: AgendaItem;
  readonly organizationItemId: Id;
  readonly responsible: Holder | null;
}

/** The occurrence of an item for a due day, if the day is inside its active range and the window. */
function occurrence(row: ItemRow, key: string, due: LocalDate, query: SourceQuery, ruleText: { ruleKey: string; shiftedFrom: LocalDate | null }): OrganizationOccurrence | null {
  if (!inWindow(due, query.from, query.to) || !activeOn({ from: row.activeFrom, to: row.activeTo }, due)) return null;
  return {
    organizationItemId: row.id,
    responsible: row.responsible ?? null,
    item: {
      key,
      family: row.family,
      kind: row.kind,
      titleKey: 'huvela.agenda.items.organization_item',
      params: { title: row.title },
      legalEntityId: row.legalEntityId,
      establishmentId: row.establishmentId,
      due,
      explanation: { ruleKey: ruleText.ruleKey, params: {}, citation: null, unconfirmed: null, shiftedFrom: ruleText.shiftedFrom },
      completion: 'open',
      link: null,
      dataClass: null,
    },
  };
}

/** Every occurrence of the active Organization items of the Legal Entities in a window. */
export async function organizationOccurrences(ctx: OperationContext, query: SourceQuery, families: readonly string[] | null): Promise<OrganizationOccurrence[]> {
  if (query.legalEntityIds.length === 0) return [];
  const rows = await ctx.tx.select().from(agendaOrganizationItem)
    .where(and(
      eq(agendaOrganizationItem.organizationId, ctx.organization.id),
      eq(agendaOrganizationItem.state, 'active'),
      inArray(agendaOrganizationItem.legalEntityId, [...query.legalEntityIds]),
      ...(families ? [inArray(agendaOrganizationItem.family, [...families])] : []),
    ));
  const found: OrganizationOccurrence[] = [];
  const calendars = new Map<string, Calendar>();
  for (const row of rows) {
    const keyStem = `organization.${row.id}`;
    if (row.schedule.kind === 'once') {
      const hit = occurrence(row, occurrenceKey(keyStem, row.schedule.date), row.schedule.date, query, { ruleKey: 'huvela.agenda.rules.once', shiftedFrom: null });
      if (hit) found.push(hit);
      continue;
    }
    const recurrence = recurrenceOf(row.schedule);
    if (!recurrence) continue;
    const calendarKey = `${row.legalEntityId}:${row.establishmentId ?? ''}`;
    let calendar = calendars.get(calendarKey);
    if (!calendar) {
      calendar = await calendarOfItem(ctx, row);
      calendars.set(calendarKey, calendar);
    }
    const rule: DeadlineRule = row.schedule.rule;
    for (const period of periodsFor(recurrence, query.from, query.to, recurrence.every === 'month' ? 2 : 12)) {
      if (period.end < row.activeFrom || (row.activeTo !== null && period.start > row.activeTo)) continue;
      const result = await deadline(ctx, { calendar, rule, anchor: ruleAnchor(rule, period.start) });
      if (result.status !== 'found') continue;
      const hit = occurrence(row, occurrenceKey(keyStem, period.label), result.date, query, {
        ruleKey: `huvela.agenda.rules.${row.schedule.kind}`,
        shiftedFrom: result.explanation.start === result.date ? null : result.explanation.start,
      });
      if (hit) found.push(hit);
    }
  }
  return found;
}
