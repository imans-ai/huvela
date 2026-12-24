/**
 * Vacation at risk, computed when read and never stored: per lot,
 *
 * - `latestStart = useBy − remaining days + 1`: the last day a single period can start and still
 *   end by the deadline;
 * - `latestNotice = latestStart − notice days`: the last day the notice can be given in time;
 * - `overdueSince = useBy + 1`.
 *
 * Alert leads are measured against the latest feasible notice, never against the deadline: the
 * first lead (a Company Policy, 90 days when unset) opens `to_program`, the last third of it is
 * `notice_due`, after the latest notice the lot is `expiring`, after the deadline `overdue`. An
 * accruing period whose cash-out request deadline is near is `cash_out_window_open`. Silence never
 * postpones a deadline: the dates move only with the lot.
 */
import { LocalDate } from '../../../../kernel/time';
import type { RiskBucket } from './states';

export interface RiskInput {
  readonly asOf: LocalDate;
  readonly state: 'accruing' | 'vested' | 'forfeited' | 'expired' | 'closed' | 'needs_review';
  readonly useBy: LocalDate | null;
  /** Days of the lot not yet programmed, sold or taken. */
  readonly unprogrammedDays: number;
  readonly noticeDays: number;
  /** The first alert lead in days before the latest notice. */
  readonly leadDays: number;
  /** The last day the worker may ask to sell days of the period, if the regime has a cash-out. */
  readonly cashOutRequestBy: LocalDate | null;
  /** Whether days of the period were already sold or asked for. */
  readonly cashOutAsked: boolean;
}

export interface RiskReading {
  readonly bucket: RiskBucket | null;
  readonly latestStart: LocalDate | null;
  readonly latestNotice: LocalDate | null;
  readonly overdueSince: LocalDate | null;
  /** The next alert date, for the due work that notifies at each lead. */
  readonly nextAlertOn: LocalDate | null;
}

/** The three alert dates of a lot: the first lead, two thirds of it, one third of it before the latest notice. */
export function alertDates(latestNotice: LocalDate, leadDays: number): readonly LocalDate[] {
  const leads = [leadDays, Math.round((leadDays * 2) / 3), Math.round(leadDays / 3)];
  return leads.map(lead => LocalDate.addDays(latestNotice, -lead));
}

export function riskOf(input: RiskInput): RiskReading {
  const none: RiskReading = { bucket: null, latestStart: null, latestNotice: null, overdueSince: null, nextAlertOn: null };
  if (input.state === 'accruing') {
    if (!input.cashOutRequestBy || input.cashOutAsked) return none;
    const opens = LocalDate.addDays(input.cashOutRequestBy, -Math.round(input.leadDays / 3));
    const open = LocalDate.compare(opens, input.asOf) <= 0 && LocalDate.compare(input.asOf, input.cashOutRequestBy) <= 0;
    return { ...none, bucket: open ? 'cash_out_window_open' : null, nextAlertOn: LocalDate.compare(input.asOf, opens) < 0 ? opens : null };
  }
  if (input.state !== 'vested' || input.useBy === null || input.unprogrammedDays <= 0) return none;
  const latestStart = LocalDate.addDays(input.useBy, -Math.ceil(input.unprogrammedDays) + 1);
  const latestNotice = LocalDate.addDays(latestStart, -input.noticeDays);
  const overdueSince = LocalDate.addDays(input.useBy, 1);
  const alerts = alertDates(latestNotice, input.leadDays);
  const [first, , last] = alerts;
  let bucket: RiskBucket | null = null;
  if (LocalDate.compare(input.asOf, overdueSince) >= 0) bucket = 'overdue';
  else if (LocalDate.compare(input.asOf, latestNotice) > 0) bucket = 'expiring';
  else if (last && LocalDate.compare(input.asOf, last) >= 0) bucket = 'notice_due';
  else if (first && LocalDate.compare(input.asOf, first) >= 0) bucket = 'to_program';
  const nextAlertOn = alerts.find(date => LocalDate.compare(date, input.asOf) > 0) ?? null;
  return { bucket, latestStart, latestNotice, overdueSince, nextAlertOn };
}
