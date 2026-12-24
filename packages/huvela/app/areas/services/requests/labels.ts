/**
 * The words and dates of Service Requests, as pure functions: a Service's name in the reader's
 * language, a date and time in the reader's locale, and the colour of a state (always beside its
 * label, never alone).
 */
import { localized } from './form';
import type { DeskState, LocalizedText, RequesterState } from './types';

type Translate = (key: string, params?: Record<string, unknown>) => string;

/** A Desk Service's name for the reader, or the generic name when HR gave none in any locale. */
export function deskServiceName(labels: LocalizedText, locale: string, t: Translate): string {
  return localized(labels, locale) || t('huvela.services.desk.service.label');
}

/** An instant as a date and time in the reader's locale. */
export function localDateTime(instant: string, locale: string): string {
  const date = new Date(instant);
  if (Number.isNaN(date.getTime())) return instant;
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}

/** An instant as a date in the reader's locale. */
export function localDate(instant: string, locale: string): string {
  const date = new Date(instant);
  if (Number.isNaN(date.getTime())) return instant;
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', ...(/^\d{4}-\d{2}-\d{2}$/.test(instant) ? { timeZone: 'UTC' } : {}) }).format(date);
}

type Lane = 'warning' | 'info' | 'success' | 'neutral';

const REQUESTER_COLORS: Readonly<Record<RequesterState, Lane>> = {
  received: 'info',
  being_handled: 'info',
  waiting_for_you: 'warning',
  resolved: 'success',
  closed: 'neutral',
  cancelled: 'neutral',
};

const DESK_COLORS: Readonly<Record<DeskState, Lane>> = {
  open: 'info',
  waiting_requester: 'warning',
  on_hold: 'neutral',
  resolved: 'success',
  closed: 'neutral',
  cancelled: 'neutral',
};

export const requesterStateColor = (state: RequesterState): Lane => REQUESTER_COLORS[state];
export const deskStateColor = (state: DeskState): Lane => DESK_COLORS[state];
