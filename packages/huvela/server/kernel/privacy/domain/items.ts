/**
 * Item clocks: an item-scoped retention rule for single records that end on their
 * own day (a stored "first opened" date, a comment, the text of a hidden Recognition). Pure.
 *
 * A clock has one or more triggers, each a number of days after a date of the item (a `field`, such
 * as its expiry) or after something that happens to it (an `event`, such as the request closing).
 * An item falls due on the earliest day any trigger with a date gives; while no trigger has a date it
 * is never due. A Legal Hold covers an item as it covers a record: every part of its scope that is
 * named must match, the hold's instance being the item itself and its Person any of the Persons the
 * item is about.
 */
import type { Id } from '../../ids';
import { LocalDate } from '../../time';
import type { HoldScope, InstanceKey } from './holds';

/** One trigger: `afterDays` whole days after a date of the item, or after an event of it. */
export type ItemTrigger
  = | { readonly field: string; readonly afterDays: number }
    | { readonly event: string; readonly afterDays: number };

/** The name a trigger's date is stored under: its field or its event. */
export const triggerName = (trigger: ItemTrigger): string => ('field' in trigger ? trigger.field : trigger.event);

/** The dates known for an item, by trigger name; an absent name has no date yet. */
export type ItemDates = Readonly<Record<string, LocalDate>>;

/**
 * The first day an item may be disposed of: for each trigger with a date, that date plus its days;
 * the earliest wins. `null` while no trigger has a date.
 */
export function itemDue(triggers: readonly ItemTrigger[], dates: ItemDates): LocalDate | null {
  let due: LocalDate | null = null;
  for (const trigger of triggers) {
    const name = triggerName(trigger);
    const on = Object.hasOwn(dates, name) ? dates[name] : undefined;
    if (on === undefined) continue;
    const candidate = LocalDate.addDays(on, trigger.afterDays);
    if (due === null || candidate < due) due = candidate;
  }
  return due;
}

const KEY = /^[a-z][a-z0-9-]*\.[a-z][a-z0-9_]*$/;
const NAME = /^[a-z][A-Za-z0-9_]*$/;

/**
 * What is wrong with a clock's declaration, or `null`: its key is `<module folder>.<snake_case>` of
 * the same module as its activity; it has at least one trigger; trigger names are unique and start
 * with a lower-case letter; days are whole and not negative.
 */
export function clockProblem(clock: { readonly key: string; readonly activity: string; readonly triggers: readonly ItemTrigger[] }): string | null {
  if (!KEY.test(clock.key)) return `An item clock is <module folder>.<snake_case>, not "${clock.key}"`;
  if (clock.key.split('.')[0] !== clock.activity.split('.')[0]) return `Item clock ${clock.key} belongs to another module than its activity ${clock.activity}`;
  if (clock.triggers.length === 0) return `Item clock ${clock.key} has no trigger`;
  const names = new Set<string>();
  for (const trigger of clock.triggers) {
    if ('field' in trigger && 'event' in trigger) return `Item clock ${clock.key} has a trigger with both a field and an event`;
    const name = triggerName(trigger);
    if (!NAME.test(name)) return `Item clock ${clock.key} has a trigger named "${name}"`;
    if (names.has(name)) return `Item clock ${clock.key} names the trigger "${name}" twice`;
    names.add(name);
    if (!Number.isSafeInteger(trigger.afterDays) || trigger.afterDays < 0) return `Item clock ${clock.key} counts ${String(trigger.afterDays)} days after "${name}"`;
  }
  return null;
}

/** One clocked item as a Legal Hold sees it. */
export interface HeldItem {
  readonly activity: string;
  /** `null`: the item belongs to no single Legal Entity; any hold naming a Legal Entity covers it. */
  readonly legalEntityId: Id | null;
  /** The Persons the item is about; a hold naming a Person covers the item when it is one of them. */
  readonly personIds: readonly Id[];
  readonly item: InstanceKey;
}

/** Whether a hold covers a clocked item. An item of no Legal Entity is covered by a hold on any (the safer reading). */
export function holdCoversItem(hold: HoldScope, item: HeldItem): boolean {
  return (hold.personId === null || item.personIds.includes(hold.personId))
    && (hold.legalEntityId === null || item.legalEntityId === null || hold.legalEntityId === item.legalEntityId)
    && (hold.activity === null || hold.activity === item.activity)
    && (hold.instance === null || hold.instance === undefined || (hold.instance.kind === item.item.kind && hold.instance.id === item.item.id));
}
