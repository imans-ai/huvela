/**
 * Celebrations: birthdays and work anniversaries, computed when read and never stored. Pure.
 *
 * - A birthday is the day and month a person published through the Directory (opt-in), never the
 *   year; on 29 February it falls on 28 February in a year without one.
 * - A work anniversary is a whole number of years, one or more, from the recognised service start
 *   or the relationship's start; on by default, with an opt-out and an option to hide the number.
 * - Excluded: anyone without a linked Host User (they could neither opt in nor opt out) and anyone
 *   the viewer's Directory does not list (a Visibility Restriction, a scope narrower than the
 *   Celebration scope). Pre-hires and ended relationships never reach this rule: only
 *   relationships in force are candidates. People on leave or in notice are included and not
 *   labelled.
 * - The audience is the viewer's unit, Establishment or the whole Organization (an Organization
 *   setting), as Relationship Predicates over the viewer's own relationships in force.
 */
import type { Id } from '../../../kernel/ids';
import type { RelationshipPredicate } from '../../../kernel/people-port';
import { LocalDate } from '../../../kernel/time';
import type { AnniversaryDisplay, CelebrationScope } from './model';

export const CELEBRATION_KINDS = ['birthday', 'work_anniversary'] as const;
export type CelebrationKind = (typeof CELEBRATION_KINDS)[number];

/** The longest window a read may ask for, in days. */
export const MAX_WINDOW_DAYS = 62;

export interface CelebrationCandidate {
  readonly personId: Id;
  /** The earliest service start among the person's relationships in force; `null`: none known. */
  readonly serviceFrom: LocalDate | null;
  /** The day and month the person published in the Directory; `null`: not published. */
  readonly birthday: { readonly month: number; readonly day: number } | null;
  readonly anniversary: AnniversaryDisplay;
  /** A Host User is linked to the person. */
  readonly linked: boolean;
  /** The viewer's Directory lists the person today. */
  readonly listed: boolean;
}

export interface CelebrationDay {
  readonly kind: CelebrationKind;
  readonly personId: Id;
  readonly on: LocalDate;
  /** Whole years of service; `null` for a birthday or when the person hides the number. */
  readonly years: number | null;
}

const isLeap = (year: number): boolean => (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;

/** The date a day and month falls on in a year: 29 February is 28 February in a year without one. */
export function dayInYear(year: number, month: number, day: number): LocalDate {
  if (month === 2 && day === 29 && !isLeap(year)) return LocalDate.of(year, 2, 28);
  return LocalDate.of(year, month, day);
}

/** The years a window touches, in order. */
function yearsOf(from: LocalDate, to: LocalDate): number[] {
  const first = LocalDate.parts(from).year;
  const last = LocalDate.parts(to).year;
  const years: number[] = [];
  for (let year = first; year <= last; year += 1) years.push(year);
  return years;
}

const inWindow = (on: LocalDate, from: LocalDate, to: LocalDate): boolean => LocalDate.compare(from, on) <= 0 && LocalDate.compare(on, to) <= 0;

/** Every Celebration in `[from, to]`, by date, then birthdays first, then by person. */
export function celebrationsIn(input: { readonly from: LocalDate; readonly to: LocalDate; readonly candidates: readonly CelebrationCandidate[] }): CelebrationDay[] {
  const out: CelebrationDay[] = [];
  const years = yearsOf(input.from, input.to);
  for (const candidate of input.candidates) {
    if (!candidate.linked || !candidate.listed) continue;
    for (const year of years) {
      if (candidate.birthday) {
        const on = dayInYear(year, candidate.birthday.month, candidate.birthday.day);
        if (inWindow(on, input.from, input.to)) out.push({ kind: 'birthday', personId: candidate.personId, on, years: null });
      }
      if (candidate.serviceFrom && candidate.anniversary !== 'off') {
        const start = LocalDate.parts(candidate.serviceFrom);
        const count = year - start.year;
        const on = dayInYear(year, start.month, start.day);
        if (count >= 1 && inWindow(on, input.from, input.to)) {
          out.push({ kind: 'work_anniversary', personId: candidate.personId, on, years: candidate.anniversary === 'shown' ? count : null });
        }
      }
    }
  }
  const order = (kind: CelebrationKind) => CELEBRATION_KINDS.indexOf(kind);
  return out.sort((a, b) => LocalDate.compare(a.on, b.on) || order(a.kind) - order(b.kind) || (a.personId < b.personId ? -1 : a.personId > b.personId ? 1 : 0));
}

/** What the scope reads about the viewer's relationships in force. */
export interface ViewerPlace {
  readonly unitIds: readonly Id[];
  readonly establishmentIds: readonly Id[];
}

/**
 * The Relationship Predicates of the people whose Celebrations the viewer sees: `[]` for the whole
 * Organization (every relationship in force), or `null` when the viewer has no place in the scope
 * (no relationship in force, or no known unit or Establishment), who then sees none.
 */
export function scopePredicates(scope: CelebrationScope, viewer: ViewerPlace | null): RelationshipPredicate[] | null {
  if (viewer === null) return null;
  if (scope === 'organization') return [];
  if (scope === 'unit') {
    const values = [...new Set(viewer.unitIds)];
    return values.length === 0 ? null : [{ kind: 'unit', values, descendants: false }];
  }
  const values = [...new Set(viewer.establishmentIds)];
  return values.length === 0 ? null : [{ kind: 'establishment', values }];
}

/** The Monday to Sunday week a day falls in. */
export function weekOf(on: LocalDate): { readonly from: LocalDate; readonly to: LocalDate } {
  const from = LocalDate.addDays(on, 1 - LocalDate.dayOfWeek(on));
  return { from, to: LocalDate.addDays(from, 6) };
}
