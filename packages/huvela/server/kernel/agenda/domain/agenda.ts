/**
 * The pure rules of the DP calendar (ADR 0033): the bounded window, the timing of an item when
 * read, the periods a recurring obligation falls in, which source answers each family,
 * responsibility holders, and the order of the list. No I/O: the module's queries and commands call
 * these with what they read.
 */
import type { DeadlineRule } from '../../calendar';
import type { Id } from '../../ids';
import { LocalDate } from '../../time';
import type { Completion, ItemKind } from '../ports';

/** A read covers at most thirteen months (ADR 0033: a bounded read). */
export const MAX_WINDOW_MONTHS = 13;

/** An open item falling due within this many days is due soon. */
export const DUE_SOON_DAYS = 7;

/** How an open item stands today; `closed` once its owner (or a mark) says done, waived or not applicable. */
export const TIMINGS = ['upcoming', 'due_soon', 'overdue', 'missed', 'closed'] as const;
export type Timing = (typeof TIMINGS)[number];

/** Kinds that happen on their day: once past, they cannot be done late, only missed. */
const ON_THE_DAY: readonly ItemKind[] = ['recurring_event', 'milestone'];

/** Why a window is refused, or `null` when it can be read. */
export function windowProblem(from: LocalDate, to: LocalDate): 'window_reversed' | 'window_too_long' | null {
  if (to < from) return 'window_reversed';
  if (LocalDate.addMonths(from, MAX_WINDOW_MONTHS) < to) return 'window_too_long';
  return null;
}

/**
 * The timing of an item on `today` (in its Legal Entity's zone). An open item past its due day is
 * `overdue` while it can still be done, and `missed` when it can no longer be: its window has ended,
 * or it is an event or a milestone that happens on its day.
 */
export function timingOf(item: { due: LocalDate; window?: { to: LocalDate } | null; kind: ItemKind; completion: Completion }, today: LocalDate, dueSoonDays = DUE_SOON_DAYS): Timing {
  if (item.completion !== 'open') return 'closed';
  if (today <= item.due) return LocalDate.daysBetween(today, item.due) <= dueSoonDays ? 'due_soon' : 'upcoming';
  if (item.window && today > item.window.to) return 'missed';
  return ON_THE_DAY.includes(item.kind) ? 'missed' : 'overdue';
}

/** Overdue and missed first, then by due day, then by key, so the list reads the same every time. */
export function listOrder(a: { timing: Timing; due: LocalDate; key: string }, b: { timing: Timing; due: LocalDate; key: string }): number {
  const late = (timing: Timing) => (timing === 'overdue' || timing === 'missed' ? 0 : 1);
  return late(a.timing) - late(b.timing) || LocalDate.compare(a.due, b.due) || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
}

/** The Monday of the week of a date, to group the list by week. */
export function weekOf(date: LocalDate): LocalDate {
  return LocalDate.addDays(date, 1 - LocalDate.dayOfWeek(date));
}

// ---------------------------------------------------------------------------------------------
// Recurring obligations

/** How often a recurring obligation falls: every month, or once a year in a month (1–12). */
export type Recurrence
  = | { readonly every: 'month' }
    | { readonly every: 'year'; readonly month: number };

/** One period of a recurring obligation: its label (`2026-10`, `2026`), first and last day. */
export interface Period {
  readonly label: string;
  readonly start: LocalDate;
  readonly end: LocalDate;
}

const pad = (value: number) => String(value).padStart(2, '0');

/**
 * The periods whose deadline may fall in a window. A deadline falls at most `reach` months after
 * its period starts (twelve by default), so periods starting that long before the window are
 * included; the caller keeps the occurrences whose due day lands inside it.
 */
export function periodsFor(recurrence: Recurrence, from: LocalDate, to: LocalDate, reach = 12): Period[] {
  const periods: Period[] = [];
  if (recurrence.every === 'month') {
    let month = LocalDate.addMonths(LocalDate.startOfMonth(from), -reach);
    while (month <= to) {
      const { year, month: number } = LocalDate.parts(month);
      periods.push({ label: `${year}-${pad(number)}`, start: month, end: LocalDate.endOfMonth(month) });
      month = LocalDate.addMonths(month, 1);
    }
    return periods;
  }
  const first = LocalDate.parts(from).year - Math.ceil(reach / 12);
  const last = LocalDate.parts(to).year;
  for (let year = first; year <= last; year += 1) {
    const start = LocalDate.of(year, recurrence.month, 1);
    periods.push({ label: String(year), start, end: LocalDate.endOfMonth(start) });
  }
  return periods;
}

/** The key of one occurrence of a recurring obligation: its code and its period. */
export const occurrenceKey = (code: string, period: string) => `${code}:${period}`;

/** Whether a due day lies in an inclusive window. */
export const inWindow = (due: LocalDate, from: LocalDate, to: LocalDate) => from <= due && due <= to;

// ---------------------------------------------------------------------------------------------
// Organization items

/** When an Organization item falls due: once, every month by a rule, or once a year by a rule. */
export type OrganizationSchedule
  = | { readonly kind: 'once'; readonly date: LocalDate }
    | { readonly kind: 'monthly'; readonly rule: DeadlineRule }
    | { readonly kind: 'yearly'; readonly month: number; readonly rule: DeadlineRule };

/** The recurrence of a recurring schedule; `null` for a one-off item. */
export function recurrenceOf(schedule: OrganizationSchedule): Recurrence | null {
  if (schedule.kind === 'once') return null;
  return schedule.kind === 'monthly' ? { every: 'month' } : { every: 'year', month: schedule.month };
}

/** Why a schedule is refused, or `null`. Rules themselves are checked by the calendar kernel. */
export function scheduleProblem(schedule: OrganizationSchedule): 'month_out_of_range' | null {
  if (schedule.kind === 'yearly' && !(Number.isInteger(schedule.month) && schedule.month >= 1 && schedule.month <= 12)) return 'month_out_of_range';
  return null;
}

/** Whether a day is inside an item's active range (`to` inclusive, open-ended when `null`). */
export const activeOn = (range: { from: LocalDate; to: LocalDate | null }, day: LocalDate) => range.from <= day && (range.to === null || day <= range.to);

// ---------------------------------------------------------------------------------------------
// Which source answers a family

/** What the registry needs to know of a source to decide who answers a family. */
export interface SourceClaim {
  readonly code: string;
  readonly families: readonly string[];
  readonly authoritative: boolean;
}

/** The source answering each family, and the families a non-authoritative source lost to an authoritative one. */
export interface Answering {
  readonly byFamily: ReadonlyMap<string, string>;
  readonly superseded: readonly { readonly family: string; readonly code: string; readonly by: string }[];
}

/**
 * One source per obligation family: an authoritative source replaces a non-authoritative one for
 * the families it claims. Two sources of the same standing for one family are a wiring error.
 */
export function answering(sources: readonly SourceClaim[]): Answering {
  const byFamily = new Map<string, SourceClaim>();
  const superseded: { family: string; code: string; by: string }[] = [];
  for (const source of sources) {
    for (const family of source.families) {
      const holder = byFamily.get(family);
      if (!holder) {
        byFamily.set(family, source);
        continue;
      }
      if (holder.authoritative === source.authoritative) {
        throw new TypeError(`Agenda family ${family} is answered by both ${holder.code} and ${source.code}; one source answers each family`);
      }
      const [winner, loser] = source.authoritative ? [source, holder] : [holder, source];
      byFamily.set(family, winner);
      superseded.push({ family, code: loser.code, by: winner.code });
    }
  }
  return { byFamily: new Map([...byFamily].map(([family, source]) => [family, source.code])), superseded };
}

// ---------------------------------------------------------------------------------------------
// Responsibility

/**
 * Who answers for a family at a Legal Entity: the holders of an Access Profile there, a named
 * Person, an external party named in text (never notified: "nobody in Huvela"), or explicitly nobody.
 */
export type Holder
  = | { readonly kind: 'profile'; readonly profile: string }
    | { readonly kind: 'person'; readonly personId: Id }
    | { readonly kind: 'external'; readonly name: string }
    | { readonly kind: 'nobody' };

/** Why a holder is refused, or `null`. */
export function holderProblem(holder: Holder): 'profile_required' | 'external_name_required' | null {
  if (holder.kind === 'profile' && holder.profile.trim() === '') return 'profile_required';
  if (holder.kind === 'external' && holder.name.trim() === '') return 'external_name_required';
  return null;
}

/** A holder in Huvela who can be told: a profile or a named Person. */
export const notifiable = (holder: Holder | null) => holder !== null && (holder.kind === 'profile' || holder.kind === 'person');

/**
 * The filter "responsible" of the list: mine, nobody (no holder, or nobody in Huvela), or one holder
 * by its token (`profile:<key>`, `person:<id>`, `external`).
 */
export type ResponsibleFilter = 'me' | 'unassigned' | `profile:${string}` | `person:${string}` | 'external';

/** The token of a holder, as the responsible filter names it. */
export function holderToken(holder: Holder | null): string {
  if (holder === null || holder.kind === 'nobody') return 'unassigned';
  if (holder.kind === 'external') return 'external';
  return holder.kind === 'profile' ? `profile:${holder.profile}` : `person:${holder.personId}`;
}
