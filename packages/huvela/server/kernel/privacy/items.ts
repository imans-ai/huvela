/**
 * Item clocks: item-scoped retention for single records of one processing activity
 * that end on their own day, not with the Person's record: the stored "first opened" date of a Read
 * Confirmation Request 90 days after the announcement expires, a comment 24 months after
 * publication, the text of a hidden Recognition 90 days after it was hidden.
 *
 * A module defines a clock (`defineItemClock`) and registers it from its composition file
 * (`registerItemClock`). Inside its own commands it tracks each item (`trackItem`, with the dates of
 * its `field` triggers), reports what happens to it (`recordItemEvent`, for `event` triggers) and,
 * when it removes the item by another path, stops its clock (`stopItemClock`). The kernel keeps the
 * due date (the earliest trigger wins), puts the sweep on the scheduler for it, and lists the item
 * in a disposal batch once it is due and no Legal Hold covers it; executing the batch calls the
 * clock's `dispose` for that item alone, inside the disposal path.
 *
 * Hidden: the due-date arithmetic and its recomputation when a clock's days change, the sweep, the
 * hold check repeated at execution, and merges of the Persons an item names.
 */
import { and, eq, sql } from 'drizzle-orm';
import { type AuditSubject, recordAuditEvent } from '../audit';
import { type CommandContext, defineCommand, defineQuery } from '../http';
import type { Id, SubjectKind, SubjectRef } from '../ids';
import { schedule } from '../scheduler';
import { type LocalDate, TimeZone } from '../time';
import { type ItemDates, type ItemTrigger, clockProblem, itemDue, triggerName } from './domain/items';
import { refuse } from './errors';
import { checkInstanceKind } from './instances';
import { clockedItemKind } from './kinds';
import { declarationOf } from './registry';
import { type ClockedItemState, clockedItem } from './schema';
import { sweepWork } from './work';

export type { ItemTrigger } from './domain/items';

/** The item a clock's `dispose` receives: what to remove, and whom it was about. */
export interface ClockedItemRef {
  readonly item: SubjectRef;
  readonly legalEntityId: Id | null;
  readonly personIds: readonly Id[];
}

export interface ItemClock {
  /** `<module folder>.<snake_case>`, of the same module as `activity` (`intranet.first_opened`). */
  readonly key: string;
  /** The processing activity, declared in the module's `privacy.ts`, whose data the items are. */
  readonly activity: string;
  /** The subject kind of the items, registered by the module. */
  readonly itemKind: SubjectKind;
  /** When an item falls due: each trigger `afterDays` after its date; the earliest wins. */
  readonly triggers: readonly ItemTrigger[];
  /**
   * Removes one item (deletes it, or clears the field the clock is about). Called only by the
   * disposal path, inside it, so it may delete immutable rows; it must accept an item that is
   * already gone. Return `deferred` without changing the item if a dependency still exists.
   */
  readonly dispose: (ctx: CommandContext, item: ClockedItemRef) => Promise<void> | Promise<'deferred' | undefined>;
}

/** Checks a clock's declaration (a `TypeError` at boot when it is malformed) and returns it frozen. */
export function defineItemClock(clock: ItemClock): ItemClock {
  const problem = clockProblem(clock);
  if (problem) throw new TypeError(problem);
  return Object.freeze({ ...clock, triggers: Object.freeze(clock.triggers.map(trigger => Object.freeze({ ...trigger }))) });
}

const clocks = new Map<string, ItemClock>();

/**
 * Registers a clock, from its module's composition file. Registering a clock with the same key and
 * activity again replaces it (the root may run more than once); the same key for another activity is
 * refused. Returns the unregistration, for tests.
 */
export function registerItemClock(clock: ItemClock): () => void {
  const problem = clockProblem(clock);
  if (problem) throw new TypeError(problem);
  const existing = clocks.get(clock.key);
  if (existing && existing.activity !== clock.activity) throw new TypeError(`Item clock ${clock.key} is registered twice`);
  clocks.set(clock.key, clock);
  return () => {
    if (clocks.get(clock.key) === clock) clocks.delete(clock.key);
  };
}

/** The registered clock of a key, or `undefined`. */
export const itemClockOf = (key: string): ItemClock | undefined => clocks.get(key);

/** Every registered clock, for the Processing Registry. */
export const itemClocks = (): readonly ItemClock[] => [...clocks.values()];

export interface ClockedItemView {
  /** `untracked`: no clock was started for the item. */
  readonly state: ClockedItemState | 'untracked';
  readonly item: SubjectRef;
  readonly dates: ItemDates;
  /** The first day it may be disposed of; `null` while no trigger has a date. */
  readonly dueOn: LocalDate | null;
}

type ClockedItemRow = typeof clockedItem.$inferSelect;

/** The audit subject of a clocked item: its Legal Entity, and its Person when it is about one only. */
export function clockedItemSubject(row: ClockedItemRow): AuditSubject {
  const [only, ...others] = row.personIds;
  return {
    kind: clockedItemKind,
    id: row.id,
    ...(row.legalEntityId ? { legalEntityId: row.legalEntityId } : {}),
    ...(only !== undefined && others.length === 0 ? { personId: only } : {}),
  };
}

function view(clock: ItemClock, item: SubjectRef, row: ClockedItemRow | null): ClockedItemView {
  if (!row) return { state: 'untracked', item, dates: {}, dueOn: null };
  return { state: row.state, item, dates: row.dates, dueOn: row.state === 'counting' ? itemDue(clock.triggers, row.dates) : null };
}

/** The registered clock a caller names, checked against its item (`unknown_item_clock`, `wrong_item_kind`). */
function registeredClock(clock: ItemClock, item: SubjectRef): ItemClock {
  const found = clocks.get(clock.key);
  if (!found || !declarationOf(found.activity)) throw refuse('invalid_input', 'unknown_item_clock', ['clock']);
  checkInstanceKind(item.kind, ['item']);
  if (item.kind !== found.itemKind) throw refuse('invalid_input', 'wrong_item_kind', ['item', 'kind']);
  return found;
}

async function findItem(ctx: CommandContext, clock: ItemClock, item: SubjectRef): Promise<ClockedItemRow | null> {
  const [row] = await ctx.tx.select().from(clockedItem)
    .where(and(
      eq(clockedItem.organizationId, ctx.organization.id),
      eq(clockedItem.clock, clock.key),
      eq(clockedItem.itemKind, item.kind),
      eq(clockedItem.itemId, item.id),
    ))
    .for('update');
  return row ?? null;
}

const triggerNames = (clock: ItemClock, kind: 'field' | 'event'): Set<string> =>
  new Set(clock.triggers.filter(trigger => kind in trigger).map(triggerName));

/** The stored dates with `changes` applied: a date sets a trigger's date, `null` clears it. */
function merged(dates: ItemDates, changes: Readonly<Record<string, LocalDate | null | undefined>>): ItemDates {
  const next = new Map(Object.entries(dates));
  for (const [name, on] of Object.entries(changes)) {
    if (on === undefined) continue;
    if (on === null) next.delete(name);
    else next.set(name, on);
  }
  return Object.fromEntries(next);
}

const sameDates = (a: ItemDates, b: ItemDates): boolean =>
  Object.keys(a).length === Object.keys(b).length && Object.entries(a).every(([name, on]) => b[name] === on);

/** Stores new dates and their due date, schedules the sweep for it and records the audit event. */
async function storeDates(ctx: CommandContext, clock: ItemClock, row: ClockedItemRow, dates: ItemDates, action: string): Promise<ClockedItemRow> {
  const dueOn = itemDue(clock.triggers, dates);
  const [updated] = await ctx.tx.update(clockedItem)
    .set({ dates, dueOn, version: sql`${clockedItem.version} + 1` })
    .where(eq(clockedItem.id, row.id))
    .returning() as [ClockedItemRow];
  await recordAuditEvent(ctx, {
    action,
    subject: clockedItemSubject(row),
    changes: [{ table: clockedItem, id: row.id, fields: [{ column: clockedItem.dueOn, from: row.dueOn, to: dueOn }] }],
  });
  await scheduleItemSweep(ctx, row.id, dueOn);
  return updated;
}

/** Puts the sweep on the scheduler for the day an item falls due (one row per item, moved with it). */
export async function scheduleItemSweep(ctx: CommandContext, itemId: Id, dueOn: LocalDate | null): Promise<void> {
  if (dueOn === null) return;
  await schedule(ctx, sweepWork, { subject: { kind: clockedItemKind, id: itemId }, key: `sweep:item:${itemId}`, due: { date: dueOn, timeZone: TimeZone.utc }, payload: {} });
}

export interface TrackItemInput {
  readonly clock: ItemClock;
  /** The item, of the clock's `itemKind`. */
  readonly item: SubjectRef;
  /** The Legal Entity the item belongs to; `null` or absent: none (a hold on any Legal Entity covers it). */
  readonly legalEntityId?: Id | null;
  /** The Persons the item is about (its author, its reader), for Legal Holds; empty: nobody. */
  readonly personIds?: readonly Id[];
  /** Dates of the clock's `field` triggers; a date sets one, `null` clears it, an absent one is kept. */
  readonly fields?: Readonly<Record<string, LocalDate | null>>;
}

/**
 * Starts an item's clock, or updates its Persons, Legal Entity and field dates. Called by the owning
 * module inside its own command. A name that is not a `field` trigger of the clock is refused
 * (`unknown_trigger`); a disposed or stopped item cannot be tracked again (`item_clock_ended`).
 */
export const trackItem = defineCommand('privacy.trackItem', async (ctx, input: TrackItemInput): Promise<ClockedItemView> => {
  const clock = registeredClock(input.clock, input.item);
  const fields = input.fields ?? {};
  const allowed = triggerNames(clock, 'field');
  for (const name of Object.keys(fields)) {
    if (!allowed.has(name)) throw refuse('invalid_input', 'unknown_trigger', ['fields', name]);
  }
  const personIds = [...new Set(input.personIds ?? [])];
  const legalEntityId = input.legalEntityId ?? null;
  const existing = await findItem(ctx, clock, input.item);
  if (existing && existing.state !== 'counting') throw refuse('domain_rule_violated', 'item_clock_ended');
  if (!existing) {
    const dates = merged({}, fields);
    const dueOn = itemDue(clock.triggers, dates);
    const [row] = await ctx.tx.insert(clockedItem).values({
      organizationId: ctx.organization.id,
      clock: clock.key,
      activity: clock.activity,
      itemKind: input.item.kind,
      itemId: input.item.id,
      legalEntityId,
      personIds,
      dates,
      dueOn,
      state: 'counting',
    }).returning() as [ClockedItemRow];
    await recordAuditEvent(ctx, {
      action: 'privacy.clocked_item.tracked',
      subject: clockedItemSubject(row),
      changes: [{ table: clockedItem, id: row.id, fields: [{ column: clockedItem.dueOn, to: dueOn }] }],
    });
    await scheduleItemSweep(ctx, row.id, dueOn);
    return view(clock, input.item, row);
  }
  const dates = merged(existing.dates, fields);
  const moved = legalEntityId !== existing.legalEntityId || [...personIds].sort().join() !== [...existing.personIds].sort().join();
  if (!moved && sameDates(dates, existing.dates)) return view(clock, input.item, existing);
  let row = existing;
  if (moved) {
    [row] = await ctx.tx.update(clockedItem).set({ legalEntityId, personIds }).where(eq(clockedItem.id, existing.id)).returning() as [ClockedItemRow];
  }
  return view(clock, input.item, await storeDates(ctx, clock, row, dates, 'privacy.clocked_item.changed'));
});

/**
 * Records the day an `event` trigger's event happened to an item (the request closed, the author
 * deleted the post), or clears it with `on: null` (the request reopened, the post was restored).
 * The item must be tracked (`item_not_tracked`) and still counting (`item_clock_ended`); a name
 * that is not an `event` trigger is refused (`unknown_trigger`).
 */
export const recordItemEvent = defineCommand('privacy.recordItemEvent', async (ctx, input: { clock: ItemClock; item: SubjectRef; event: string; on: LocalDate | null }): Promise<ClockedItemView> => {
  const clock = registeredClock(input.clock, input.item);
  if (!triggerNames(clock, 'event').has(input.event)) throw refuse('invalid_input', 'unknown_trigger', ['event']);
  const existing = await findItem(ctx, clock, input.item);
  if (!existing) throw refuse('domain_rule_violated', 'item_not_tracked');
  if (existing.state !== 'counting') throw refuse('domain_rule_violated', 'item_clock_ended');
  return view(clock, input.item, await storeDates(ctx, clock, existing, merged(existing.dates, { [input.event]: input.on }), 'privacy.clocked_item.event_recorded'));
});

/**
 * Stops an item's clock because its owner removed the item by another path (an erasure request, the
 * author's own purge): it is no longer proposed, and a batch already listing it defers it. Stopping
 * an untracked or ended item changes nothing.
 */
export const stopItemClock = defineCommand('privacy.stopItemClock', async (ctx, input: { clock: ItemClock; item: SubjectRef }): Promise<ClockedItemView> => {
  const clock = registeredClock(input.clock, input.item);
  const existing = await findItem(ctx, clock, input.item);
  if (!existing || existing.state !== 'counting') {
    return view(clock, input.item, existing);
  }
  const [row] = await ctx.tx.update(clockedItem)
    .set({ state: 'stopped', dueOn: null, version: sql`${clockedItem.version} + 1` })
    .where(eq(clockedItem.id, existing.id))
    .returning() as [ClockedItemRow];
  await recordAuditEvent(ctx, {
    action: 'privacy.clocked_item.stopped',
    subject: clockedItemSubject(row),
    changes: [{ table: clockedItem, id: row.id, fields: [{ column: clockedItem.state, from: 'counting', to: 'stopped' }] }],
  });
  return view(clock, input.item, row);
});

/** Where an item's clock stands, for its owner. */
export const clockedItemOf = defineQuery('privacy.clockedItem', async (ctx, input: { clock: ItemClock; item: SubjectRef }): Promise<ClockedItemView> => {
  const [row] = await ctx.tx.select().from(clockedItem)
    .where(and(
      eq(clockedItem.organizationId, ctx.organization.id),
      eq(clockedItem.clock, input.clock.key),
      eq(clockedItem.itemKind, input.item.kind),
      eq(clockedItem.itemId, input.item.id),
    ));
  return view(clocks.get(input.clock.key) ?? input.clock, input.item, row ?? null);
});
