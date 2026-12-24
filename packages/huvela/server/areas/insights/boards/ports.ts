/**
 * Ports declared by operation group `boards` of the `insights` area (pack ports, ports other
 * modules implement, registries). Re-exported by the area's `ports.ts`.
 */
import type { Period } from '../../../kernel/analytics';
import type { OperationContext } from '../../../kernel/http';
import type { Instant, LocalDate } from '../../../kernel/time';

export interface TeamKind {
  readonly kind: string;
  readonly headcount: number;
  readonly fte: number | null;
}

export interface TeamWorkforce {
  readonly current: readonly TeamKind[];
  readonly trend: readonly { on: LocalDate; headcount: number | null }[];
  readonly incoming: number;
  readonly leaving: number;
  readonly exits: number | null;
  readonly exposureYears: number;
  readonly historyIncomplete: boolean;
}

export interface TeamAdditional {
  readonly hour_bank?: number;
  readonly vacation_risk?: number;
  readonly open_slots?: number;
  readonly time_to_fill?: number | null;
  readonly engagement?: number | null;
}

export interface TeamInsightsSources {
  workforce(ctx: OperationContext, period: Period): Promise<TeamWorkforce>;
  additional(ctx: OperationContext, period: Period): Promise<TeamAdditional>;
}

let sources: TeamInsightsSources | null = null;

export function registerTeamInsightsSources(adapter: TeamInsightsSources): () => void {
  const previous = sources;
  sources = adapter;
  return () => {
    if (sources === adapter) sources = previous;
  };
}

export const teamInsightsSources = () => sources;

/** Only these two open aggregates are wired. No caller-supplied dimensions or scopes. */
export type TeamTimeMetrics = (ctx: OperationContext, period: Period) => Promise<{
  readonly absence_rate: number | null;
  readonly overtime: number | null;
  readonly provisional: boolean;
  readonly calculatedAt: Instant;
}>;

let timeMetrics: TeamTimeMetrics | null = null;

export function registerTeamTimeMetrics(reader: TeamTimeMetrics): () => void {
  const previous = timeMetrics;
  timeMetrics = reader;
  return () => {
    if (timeMetrics === reader) timeMetrics = previous;
  };
}

export const teamTimeMetrics = () => timeMetrics;
