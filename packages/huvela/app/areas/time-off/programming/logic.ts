/**
 * Pure helpers of the vacation screens: no Nuxt or Vue runtime import, so they are testable under
 * `test/client/`. The legal terms are the pack's copy; this file only orders and counts.
 */
import type { Lane, LaneSegment } from '../../../kernel/visual';
import type { BoardRow, CheckLevel, LotRow, PeriodRow, ProgrammingIssue, ProgrammingState, RiskBucket } from './types';

/** Calendar days of a period, both ends included (`YYYY-MM-DD`). */
export function daysOf(startsOn: string, endsOn: string): number {
  const from = Date.UTC(Number(startsOn.slice(0, 4)), Number(startsOn.slice(5, 7)) - 1, Number(startsOn.slice(8, 10)));
  const to = Date.UTC(Number(endsOn.slice(0, 4)), Number(endsOn.slice(5, 7)) - 1, Number(endsOn.slice(8, 10)));
  return Math.round((to - from) / 86_400_000) + 1;
}

/** The last day of a period of `days` from `startsOn`. */
export function endFor(startsOn: string, days: number): string {
  const date = new Date(Date.UTC(Number(startsOn.slice(0, 4)), Number(startsOn.slice(5, 7)) - 1, Number(startsOn.slice(8, 10)) + Math.max(days, 1) - 1));
  return date.toISOString().slice(0, 10);
}

export const LEVEL_ORDER: readonly CheckLevel[] = ['error', 'needs_review', 'exception', 'warning'];

export const LEVEL_COLOR: Readonly<Record<CheckLevel, 'error' | 'warning' | 'info' | 'neutral'>> = {
  error: 'error',
  needs_review: 'warning',
  exception: 'warning',
  warning: 'info',
};

/** Issues worst first, then by period. */
export function sortIssues(issues: readonly ProgrammingIssue[]): ProgrammingIssue[] {
  return [...issues].sort((a, b) => LEVEL_ORDER.indexOf(a.level) - LEVEL_ORDER.indexOf(b.level) || (a.periodIndex ?? -1) - (b.periodIndex ?? -1));
}

export const BUCKET_COLOR: Readonly<Record<RiskBucket, 'error' | 'warning' | 'info' | 'neutral'>> = {
  overdue: 'error',
  expiring: 'error',
  notice_due: 'warning',
  to_program: 'info',
  cash_out_window_open: 'neutral',
};

export const STATE_COLOR: Readonly<Record<ProgrammingState, 'success' | 'warning' | 'info' | 'neutral' | 'error'>> = {
  draft: 'neutral',
  pending: 'info',
  returned: 'warning',
  awaiting_programming: 'warning',
  awaiting_acceptance: 'warning',
  confirmed: 'success',
  rejected: 'error',
  withdrawn: 'neutral',
  cancelled: 'neutral',
};

/** The lots a worker can place days on now: vested with free days, oldest deadline first. */
export function placeableLots(lots: readonly LotRow[]): LotRow[] {
  return lots
    .filter(lot => lot.state === 'vested' && lot.available > 0)
    .sort((a, b) => (a.useBy ?? '9999').localeCompare(b.useBy ?? '9999'));
}

/** The open (accruing) lot, whose days are shown as "being earned". */
export function accruingLot(lots: readonly LotRow[]): LotRow | null {
  return lots.find(lot => lot.state === 'accruing') ?? null;
}

/** Twelve month columns from a first month (`YYYY-MM`), for the board. */
export function monthsFrom(from: string, count = 12): string[] {
  const year = Number(from.slice(0, 4));
  const month = Number(from.slice(5, 7)) - 1;
  return Array.from({ length: count }, (_, index) => {
    const date = new Date(Date.UTC(year, month + index, 1));
    return date.toISOString().slice(0, 7);
  });
}

/** Whether a period touches a month (`YYYY-MM`). */
export function inMonth(period: Pick<PeriodRow, 'startsOn' | 'endsOn'>, month: string): boolean {
  return period.startsOn.slice(0, 7) <= month && month <= period.endsOn.slice(0, 7);
}

/** The first and last day of a board range of `count` months from `from` (`YYYY-MM`). */
export function rangeOf(from: string, count = 12): { from: string; to: string } {
  const months = monthsFrom(from, count + 1);
  const next = months.at(-1)!;
  const last = new Date(Date.UTC(Number(next.slice(0, 4)), Number(next.slice(5, 7)) - 1, 0));
  return { from: `${from}-01`, to: last.toISOString().slice(0, 10) };
}

/** A copy key of the Country Pack that serves a regime (`br.clt_vacation` → `huvela.pack.br.time_off.vacation.<suffix>`). */
export function packKey(regimeCode: string, suffix: string): string {
  const [pack] = regimeCode.split('.');
  return `huvela.pack.${pack ?? 'generic'}.time_off.vacation.${suffix}`;
}

/** For short notice the number of days actually given determines the plural. */
export function checkText(regimeCode: string, issue: ProgrammingIssue, translate: (key: string, params: ProgrammingIssue['params'], count?: number) => string): string {
  const given = issue.params.given;
  return translate(packKey(regimeCode, `checks.${issue.code}`), issue.params, issue.code === 'short_notice' && typeof given === 'number' ? given : undefined);
}

/** A regime's own copy key (`br.clt_vacation` → `huvela.pack.br.time_off.vacation.regimes.clt_vacation.<suffix>`). */
export function regimeKey(regimeCode: string, suffix: string): string {
  const [pack, regime] = regimeCode.split('.');
  return `huvela.pack.${pack ?? 'generic'}.time_off.vacation.regimes.${regime ?? regimeCode}.${suffix}`;
}

/** The day after a date (`YYYY-MM-DD`): a lane segment's `to` is the first day it no longer holds. */
export function dayAfter(date: string): string {
  return new Date(Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10)) + 1)).toISOString().slice(0, 10);
}

/** The words a board lane needs, from the page's copy. */
export interface BoardWords {
  readonly lot: (lot: LotRow) => string;
  readonly lotDetails: (lot: LotRow) => readonly string[];
  readonly period: (period: BoardRow['periods'][number]) => string;
  readonly late: (days: number) => string;
  readonly away: string;
  readonly mustStart: (lot: LotRow) => string;
  readonly person: (row: BoardRow) => string;
}

/**
 * The board as lanes: one lane per person, each lot a dashed bar from its earning date to its
 * use-by date (toned by its risk, which its label also says), the programmed periods solid (striped
 * when days pass the deadline), other absences neutral with no reason, and a marker on the last day
 * a lot's vacation can start.
 */
export function boardLanes(rows: readonly BoardRow[], words: BoardWords): Lane[] {
  return rows.map((row): Lane => {
    const lots = row.lots.filter(lot => lot.state === 'vested' || lot.state === 'accruing' || lot.state === 'needs_review');
    return {
      id: row.relationshipId,
      label: words.person(row),
      segments: [
        ...lots.map((lot): LaneSegment => ({
          id: `lot:${lot.id}`,
          from: lot.earnFrom,
          to: dayAfter(lot.useBy ?? lot.earnTo),
          label: words.lot(lot),
          tone: lot.risk.bucket ? BUCKET_COLOR[lot.risk.bucket] : 'neutral',
          pattern: 'dashed',
          details: words.lotDetails(lot),
        })),
        ...row.periods.map((period): LaneSegment => ({
          id: `period:${period.programmingId}:${period.sequence}`,
          from: period.startsOn,
          to: dayAfter(period.endsOn),
          label: words.period(period),
          tone: STATE_COLOR[period.state],
          ...(period.lateDays > 0 ? { pattern: 'striped' as const, details: [words.late(period.lateDays)] } : {}),
          href: `/huvela/time-off/vacation/${period.programmingId}`,
        })),
        ...row.otherAbsences.map((absence, index): LaneSegment => ({
          id: `away:${row.relationshipId}:${index}`,
          from: absence.from,
          to: dayAfter(absence.to),
          label: words.away,
          tone: 'neutral',
        })),
      ],
      markers: lots.flatMap(lot => (lot.risk.latestStart !== null && lot.available > 0
        ? [{ id: `start:${lot.id}`, on: lot.risk.latestStart, label: words.mustStart(lot) }]
        : [])),
    };
  });
}
