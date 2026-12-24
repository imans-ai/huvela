/** The response shapes of the `closing` group's routes, as the client reads them, and the helpers its screens share. */
import type { TimelineDayView } from '../results/types';

export type SheetState = 'open' | 'reviewed' | 'closed' | 'superseded' | 'discarded';
export type ComputedState = SheetState | 'ready' | 'blocked';
export type WorkerResponse = 'pending' | 'acknowledged' | 'contested' | 'not_acknowledged';
export type Gate = 'period_ended' | 'manager_review' | 'acquisition' | 'blocking_findings' | 'pending_treatment' | 'open_contest';
export const PIPELINE = ['blocked', 'ready', 'reviewed', 'closed', 'accepted'] as const;
export type PipelineSegment = (typeof PIPELINE)[number];

export interface GateOutcome {
  readonly gate: Gate;
  readonly passed: boolean;
  readonly waived: boolean;
  readonly count: number;
}

export interface PeriodView {
  readonly id: string;
  readonly calendarId: string;
  readonly legalEntityId: string;
  readonly startsOn: string;
  readonly endsOn: string;
  readonly competence: string;
  readonly reviewDeadline: string;
  readonly closingDate: string;
  readonly state: 'open' | 'in_review' | 'closed';
}

export interface CalendarView {
  readonly id: string;
  readonly legalEntityId: string;
  readonly establishmentId: string | null;
  readonly startDay: number;
  readonly competenceRule: 'end_month' | 'start_month';
  readonly reviewDays: number;
  readonly closingDays: number;
  readonly effectiveFrom: string;
  readonly managerReviewGate: boolean;
}

export interface SheetSummary {
  readonly id: string;
  readonly relationshipId: string;
  readonly personId: string;
  readonly name: string | null;
  readonly periodId: string;
  readonly establishmentId: string | null;
  readonly startsOn: string;
  readonly endsOn: string;
  readonly sheetVersion: number;
  readonly state: SheetState;
  readonly computedState: ComputedState;
  readonly segment: PipelineSegment | null;
  readonly workerResponse: WorkerResponse;
  readonly final: boolean;
  readonly gates: readonly GateOutcome[];
  readonly version: number;
}

export interface EstablishmentProgress {
  readonly establishmentId: string | null;
  readonly name: string | null;
  readonly counts: Readonly<Record<PipelineSegment, number>>;
  readonly acquisitionGaps: number;
  readonly impacts: number;
}

export interface PeriodProgress {
  readonly period: PeriodView | null;
  readonly periods: readonly PeriodView[];
  readonly establishments: readonly EstablishmentProgress[];
  readonly sheets: readonly SheetSummary[];
}

export interface SheetDetail extends SheetSummary {
  readonly days: readonly { readonly day: string; readonly quantities: Readonly<Record<string, number>>; readonly findings: readonly { readonly kind: string; readonly severity: string }[] }[];
  readonly versions: readonly { readonly id: string; readonly sheetVersion: number; readonly state: SheetState; readonly closedAt: string | null; readonly reopenReason: string | null }[];
  readonly statement: { readonly html: string } | null;
  readonly carried: readonly { readonly id: string; readonly originCompetence: string; readonly originDay: string | null; readonly quantities: Readonly<Record<string, number>> }[];
}

export interface MyStatementItem {
  readonly sheetId: string;
  readonly startsOn: string;
  readonly endsOn: string;
  readonly sheetVersion: number;
  readonly state: SheetState;
  readonly workerResponse: WorkerResponse;
  readonly provisional: boolean;
}

export interface MyStatementView {
  readonly sheetId: string;
  readonly provisional: boolean;
  readonly html: string;
  readonly acknowledgement: { readonly contentHash: string; readonly statement: string; readonly locale: string } | null;
  readonly workerResponse: WorkerResponse;
  readonly canContest: boolean;
  readonly startsOn: string;
  readonly endsOn: string;
  readonly sheetVersion: number;
  readonly model: { readonly days: readonly { readonly date: string; readonly expectedSeconds: number | null; readonly workedSeconds: number | null; readonly findings: readonly string[]; readonly timeline?: TimelineDayView | null }[] };
}

export interface ImpactItem {
  readonly id: string;
  readonly sheetId: string;
  readonly name: string | null;
  readonly stream: string | null;
  readonly timeline: string | null;
  readonly touched: { readonly from: string; readonly to: string | null };
  readonly resolutions: readonly ('reopen' | 'carry' | 'no_effect')[];
}

export interface CloseOutcome {
  readonly closed: readonly string[];
  readonly refused: readonly { readonly sheetId: string; readonly gates: readonly GateOutcome[] }[];
}

/** The badge color of a sheet's computed state. */
export function sheetColor(state: ComputedState): 'success' | 'warning' | 'error' | 'neutral' | 'info' {
  if (state === 'closed') return 'success';
  if (state === 'ready' || state === 'reviewed') return 'info';
  if (state === 'blocked') return 'error';
  if (state === 'open') return 'warning';
  return 'neutral';
}

/** The gates that did not pass, for a short line under a sheet. */
export const failedGates = (gates: readonly GateOutcome[]): Gate[] => gates.filter(gate => !gate.passed).map(gate => gate.gate);
