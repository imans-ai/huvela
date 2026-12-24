/**
 * What the calendar module tells others when an Organization day changes (ADR 0044): a closed Time
 * Sheet may have used the day kind of a date that is now different.
 *
 * - The Watched Stream `calendar.day`. Its subject is the calendar the day was written on: the
 *   Establishment for a day on one Establishment, the Legal Entity for a day on all of it. The
 *   interval is the dates whose kind changed. A lock built from an Establishment's calendar watches
 *   both subjects, because a Legal Entity's day also applies there; `calendarWatches(calendar)`
 *   gives exactly those watches, so an owner never assembles them.
 * - The event `calendar.day.changed.v1`, for recomputing what is still open (results of a Time
 *   Sheet not yet closed, deadlines already computed): the stream reaches only locked periods.
 *
 * Pack holidays change only with a dataset release, which no command writes, so they report
 * nothing here.
 */
import { z } from 'zod';
import { Id } from '../ids';
import { defineEventType } from '../outbox';
import { type StreamWatch, defineStream } from '../periods';
import { LocalDate } from '../time';
import type { Calendar } from './calendars';

/** The Watched Stream of Organization day writes; its subject is a Legal Entity or an Establishment. */
export const calendarDayStream = defineStream('calendar.day');

export const DAY_CHANGES = ['added', 'removed'] as const;
export type DayChange = (typeof DAY_CHANGES)[number];

/** Published in the command that adds or removes an Organization day. Data holds references only. */
export const calendarDayChanged = defineEventType('calendar.day.changed.v1', z.object({
  dayId: Id.schema,
  legalEntityId: Id.schema,
  /** `null` for a day on the whole Legal Entity, which applies to each of its Establishments. */
  establishmentId: Id.schema.nullable(),
  /** First date whose kind changed. */
  from: LocalDate.schema,
  /** First date after the change. */
  to: LocalDate.schema,
  change: z.enum(DAY_CHANGES),
}));

/**
 * The watches a Period Lock lists to hear of every Organization day that changes a calendar: the
 * Legal Entity, and the Establishment when the calendar is one's.
 */
export function calendarWatches(calendar: Calendar): StreamWatch[] {
  const watches: StreamWatch[] = [{ stream: calendarDayStream.name, subjectId: calendar.legalEntity.id }];
  if (calendar.establishment) watches.push({ stream: calendarDayStream.name, subjectId: calendar.establishment.id });
  return watches;
}
