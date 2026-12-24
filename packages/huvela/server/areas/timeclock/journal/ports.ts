/**
 * Registries operation group `journal` of the `timeclock` area offers. Re-exported by the area's
 * `ports.ts`. `timeclock` never imports `worktime` (ADR 0041), so what the recorder needs from the
 * treatment program is filled in from `worktime`'s composition part:
 *
 * - `registerPunchZoneSource`: the Working-time Arrangement's time-zone override for a remote
 *   worker. The legal zone of a punch is that override, else the employment context's zone.
 * - `registerPunchAlertSource`: what the punch response tells the worker after recording (a band
 *   or the daily limit crossed, the earliest re-entry that keeps the rest). Alerts never block and
 *   never change what was recorded; a failing source is left out of the response.
 */
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import type { Instant, LocalDate, TimeZone } from '../../../kernel/time';

export type PunchZoneSource = (ctx: OperationContext, input: { readonly relationshipId: Id; readonly date: LocalDate }) => Promise<TimeZone | null>;

/** An alert shown with the punch receipt: a copy key with its parameters (instants end in `At`). */
export interface PunchAlert {
  readonly code: string;
  readonly messageKey: string;
  readonly params: Readonly<Record<string, string | number>>;
}

export type PunchAlertSource = (ctx: OperationContext, input: { readonly relationshipId: Id; readonly punchedAt: Instant; readonly localDate: LocalDate }) => Promise<readonly PunchAlert[]>;

const zoneSources: PunchZoneSource[] = [];
const alertSources: PunchAlertSource[] = [];

/** Registers the source of a relationship's own zone override. Returns the unregistration, for tests. */
export function registerPunchZoneSource(source: PunchZoneSource): () => void {
  if (!zoneSources.includes(source)) zoneSources.push(source);
  return () => {
    const at = zoneSources.indexOf(source);
    if (at >= 0) zoneSources.splice(at, 1);
  };
}

/** Registers a source of alerts for the punch response. Returns the unregistration, for tests. */
export function registerPunchAlertSource(source: PunchAlertSource): () => void {
  if (!alertSources.includes(source)) alertSources.push(source);
  return () => {
    const at = alertSources.indexOf(source);
    if (at >= 0) alertSources.splice(at, 1);
  };
}

/** The registered zone sources, in registration order. */
export function punchZoneSources(): readonly PunchZoneSource[] {
  return zoneSources;
}

/** The registered alert sources, in registration order. */
export function punchAlertSources(): readonly PunchAlertSource[] {
  return alertSources;
}
