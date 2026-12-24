/**
 * The offboarding plan (ADR 0082): a pure function of the notice declared, so the Notice Record and
 * the Movement's last day are computed once and cannot drift. The pack port `journeys.offboarding`
 * answers it for a country; this is the plan where no pack does (the `generic` pack's rule of the
 * log: the dates HR gave, notice days from the contract terms or an Organization default of 30, and
 * no statutory deadline).
 *
 * - The last day worked: the day HR asked for; else, for worked notice, the day the notice ends
 *   (the given day plus the notice days); else the day the notice is given.
 * - The termination date is the last day of the contract, which the termination Movement ends on:
 *   the last day worked. With notice paid in lieu the projected end runs the notice days further.
 * - Warnings: a last day before the notice is given, or a worked notice shorter than the notice days.
 */
import { LocalDate } from '../../../../kernel/time';
import type { NoticeSource, NotifyingParty, Regime } from './model';

export interface PlanInput {
  readonly notifyingParty: NotifyingParty;
  /** The day notice is given (the Communication's day once it is recorded; the planned day before). */
  readonly givenOn: LocalDate;
  readonly regime: Regime;
  /** The last day HR asked for, if any. */
  readonly requestedLastDay: LocalDate | null;
  /** The notice days the contract or the Organization names, when they do. */
  readonly noticeDays: number | null;
}

/** A legal deadline the pack returns, with what it counts from (the pack chooses the anchor). */
export interface PlanDeadline {
  readonly code: string;
  readonly owner: string;
  readonly due: LocalDate;
  readonly reference: string;
  readonly waivable: boolean;
}

export interface PlanWarning {
  readonly code: string;
  readonly params?: Readonly<Record<string, string | number>>;
}

export interface PlanResult {
  readonly notice: { readonly baseDays: number; readonly proportionalDays: number; readonly source: NoticeSource };
  readonly lastDayWorked: LocalDate;
  readonly terminationDate: LocalDate;
  readonly projectedEnd: LocalDate | null;
  readonly deadlines: readonly PlanDeadline[];
  readonly warnings: readonly PlanWarning[];
  readonly requiredDocuments: readonly string[];
  readonly requiredAcceptances: readonly string[];
}

/** The plan where no pack answers (`generic`): the dates given, the contract's or a default notice, no deadline. */
export function genericPlan(input: PlanInput, defaultDays: number): PlanResult {
  const serves = input.regime === 'worked' || input.regime === 'in_lieu';
  const baseDays = serves ? input.noticeDays ?? defaultDays : 0;
  const source: NoticeSource = input.noticeDays !== null ? 'contract' : 'organization';
  const lastDayWorked = input.requestedLastDay
    ?? (input.regime === 'worked' ? LocalDate.addDays(input.givenOn, baseDays) : input.givenOn);
  const projectedEnd = input.regime === 'in_lieu' ? LocalDate.addDays(lastDayWorked, baseDays) : null;
  const warnings: PlanWarning[] = [];
  if (LocalDate.compare(lastDayWorked, input.givenOn) < 0) warnings.push({ code: 'last_day_before_notice' });
  else if (input.regime === 'worked' && LocalDate.daysBetween(input.givenOn, lastDayWorked) < baseDays) {
    warnings.push({ code: 'worked_notice_short', params: { days: LocalDate.daysBetween(input.givenOn, lastDayWorked), noticeDays: baseDays } });
  }
  return {
    notice: { baseDays, proportionalDays: 0, source },
    lastDayWorked,
    terminationDate: lastDayWorked,
    projectedEnd,
    deadlines: [],
    warnings,
    requiredDocuments: [],
    requiredAcceptances: [],
  };
}

/** The window the Dismissal Assessment reads: from the notice to the projected end, or the termination date. */
export function assessmentWindow(plan: Pick<PlanResult, 'terminationDate' | 'projectedEnd'>, givenOn: LocalDate): { from: LocalDate; until: LocalDate } {
  const until = plan.projectedEnd ?? plan.terminationDate;
  const from = LocalDate.compare(givenOn, until) <= 0 ? givenOn : until;
  return { from, until };
}
