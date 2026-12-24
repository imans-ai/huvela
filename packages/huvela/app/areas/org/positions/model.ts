/**
 * The pure part of the Positions screens: what the routes under `/api/huvela/ui/org/positions`
 * answer (client code never imports server types, ADR 0010), the form state, its client schema of
 * the same shape as the route's, the route input, what changed between two versions, and the
 * occupancy badge. No Nuxt or Vue runtime import.
 */
import { z } from 'zod';

export const POSITION_STATES = ['planned', 'open', 'frozen', 'closed'] as const;
export type PositionState = (typeof POSITION_STATES)[number];
export type Occupancy = 'vacant' | 'partly_filled' | 'filled';
export type VersionKind = 'change' | 'correction';

export interface PositionValue {
  readonly title: string;
  readonly unitId: string;
  readonly jobId: string;
  readonly establishmentId: string;
  readonly capacity: string;
  readonly state: PositionState;
  readonly overlapUntil: string | null;
}

/** `GET /api/huvela/ui/org/positions` (one item). */
export interface PositionRow extends PositionValue {
  readonly id: string;
  readonly number: string;
  readonly on: string;
  readonly from: string;
  readonly to: string | null;
  readonly legalEntityId: string | null;
  readonly unitName: string | null;
  readonly jobCode: string | null;
  readonly jobTitle: string | null;
  readonly establishmentName: string | null;
  readonly holders: number;
  readonly used: string;
  readonly free: string;
  readonly occupancy: Occupancy;
  readonly nextChangeOn: string | null;
  readonly version: number;
}

/** `GET /api/huvela/ui/org/positions`. */
export interface PositionList {
  readonly on: string;
  readonly enabled: boolean;
  readonly positions: readonly PositionRow[];
}

export interface PositionHistoryRow extends PositionValue {
  readonly from: string;
  readonly to: string | null;
  readonly kind: VersionKind;
  readonly reason: string | null;
  readonly recordedAt: string;
  readonly scheduled: boolean;
}

/** `GET /api/huvela/ui/org/positions/[id]`. */
export interface PositionDetail {
  readonly id: string;
  readonly number: string;
  readonly version: number;
  readonly on: string;
  readonly current: PositionRow | null;
  readonly knownFrom: string | null;
  /** Oldest first. */
  readonly history: readonly PositionHistoryRow[];
  readonly holdings: readonly { readonly from: string; readonly until: string | null; readonly fte: string }[];
  readonly movements: readonly string[];
}

/** `GET /api/huvela/ui/org/position-choices` (one item). */
export interface PositionChoice {
  readonly id: string;
  readonly number: string;
  readonly title: string;
  readonly unitId: string;
  readonly unitName: string | null;
  readonly jobId: string;
  readonly jobTitle: string | null;
  readonly establishmentId: string;
  readonly establishmentName: string | null;
  readonly state: PositionState;
  readonly free: string;
}

/** `GET /api/huvela/ui/org/position-choices`. */
export interface PositionChoices {
  readonly on: string;
  readonly enabled: boolean;
  readonly positions: readonly PositionChoice[];
}

/** `POST /api/huvela/ui/org/positions/enable`. */
export interface BackfillResult {
  readonly enabled: true;
  readonly on: string;
  readonly created: number;
  readonly linked: number;
  readonly skipped: number;
}

/** `GET /api/huvela/ui/org/settings` (the part the Positions screens read). */
export interface OrgSettings {
  readonly defaultReportingMode: string;
  readonly positionManagement: boolean;
  readonly designRevision: number;
  readonly version: number;
}

// ---------------------------------------------------------------------------------------------
// Display

/** The badge colour of an occupancy. */
export function occupancyColor(occupancy: Occupancy): 'neutral' | 'warning' | 'success' {
  if (occupancy === 'filled') return 'success';
  return occupancy === 'partly_filled' ? 'warning' : 'neutral';
}

/** The badge colour of a state. */
export function stateColor(state: PositionState): 'info' | 'success' | 'warning' | 'neutral' {
  switch (state) {
    case 'open':
      return 'success';
    case 'planned':
      return 'info';
    case 'frozen':
      return 'warning';
    default:
      return 'neutral';
  }
}

/**
 * The outline pattern of a seat card, so a state never rests on colour alone (it is also the
 * card's label): solid while open, dashed while planned, dotted while frozen, double once closed.
 */
export function stateOutline(state: PositionState): string {
  switch (state) {
    case 'planned':
      return 'border-dashed';
    case 'frozen':
      return 'border-dotted';
    case 'closed':
      return 'border-double';
    default:
      return 'border-solid';
  }
}

/** The holders' full-time equivalents against the capacity, as a percentage from 0 to 100 (more is shown full). */
export function fillPercent(position: Pick<PositionRow, 'used' | 'capacity'>): number {
  const capacity = Number(position.capacity);
  if (!Number.isFinite(capacity) || capacity <= 0) return 0;
  return Math.min(100, Math.round((Number(position.used) / capacity) * 100));
}

export interface UnitGroup<P> {
  readonly unitId: string;
  readonly unitName: string | null;
  readonly positions: readonly P[];
}

/** Positions grouped under their unit, units by name, each group in the order given. */
export function groupByUnit<P extends Pick<PositionRow, 'unitId' | 'unitName'>>(positions: readonly P[]): UnitGroup<P>[] {
  const groups = new Map<string, { unitId: string; unitName: string | null; positions: P[] }>();
  for (const position of positions) {
    const group = groups.get(position.unitId) ?? { unitId: position.unitId, unitName: position.unitName, positions: [] };
    group.positions.push(position);
    groups.set(position.unitId, group);
  }
  return [...groups.values()].sort((a, b) => (a.unitName ?? '').localeCompare(b.unitName ?? ''));
}

export type PositionField = 'title' | 'unit' | 'job' | 'establishment' | 'capacity' | 'state' | 'overlap';

/** What a version changed from the one before it. */
export function positionChanges(previous: PositionValue | null, next: PositionValue): PositionField[] {
  if (previous === null) return [];
  const changed: PositionField[] = [];
  if (previous.title !== next.title) changed.push('title');
  if (previous.unitId !== next.unitId) changed.push('unit');
  if (previous.jobId !== next.jobId) changed.push('job');
  if (previous.establishmentId !== next.establishmentId) changed.push('establishment');
  if (previous.capacity !== next.capacity) changed.push('capacity');
  if (previous.state !== next.state) changed.push('state');
  if ((previous.overlapUntil ?? '') !== (next.overlapUntil ?? '')) changed.push('overlap');
  return changed;
}

// ---------------------------------------------------------------------------------------------
// Form

export interface PositionFormState {
  number: string;
  title: string;
  unitId: string | null;
  jobId: string;
  establishmentId: string;
  capacity: string;
  state: PositionState;
  overlapUntil: string;
  validFrom: string;
  /** `change` or `correction`; a string because a radio group binds one. */
  kind: string;
  reason: string;
}

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const positionSchema = z.object({
  number: z.string().trim().min(1).max(32).regex(/^[A-Za-z0-9][A-Za-z0-9._-]*$/),
  title: z.string().trim().min(1).max(200),
  unitId: z.string().min(1).nullable().refine(value => value !== null, { message: 'required' }),
  jobId: z.string().min(1),
  establishmentId: z.string().min(1),
  capacity: z.string().trim().regex(/^(?:0|[1-9]\d{0,2})(?:[.,]\d{1,4})?$/).refine(value => Number(value.replace(',', '.')) > 0, { message: 'positive' }),
  state: z.enum(POSITION_STATES),
  overlapUntil: z.union([z.literal(''), date]),
  validFrom: date,
  kind: z.string(),
  reason: z.string().max(500),
})
  .refine(state => state.kind === 'change' || state.reason.trim() !== '', { path: ['reason'], message: 'required' })
  .refine(state => state.overlapUntil === '' || state.overlapUntil >= state.validFrom, { path: ['overlapUntil'], message: 'after' });

/** A new Position, or the next version of one as read on `on`. */
export function positionFormState(position: PositionRow | null, options: { on: string }): PositionFormState {
  return {
    number: position?.number ?? '',
    title: position?.title ?? '',
    unitId: position?.unitId ?? null,
    jobId: position?.jobId ?? '',
    establishmentId: position?.establishmentId ?? '',
    capacity: position?.capacity ?? '1',
    state: position?.state ?? 'open',
    overlapUntil: position?.overlapUntil ?? '',
    validFrom: options.on,
    kind: 'change',
    reason: '',
  };
}

/** The route input of a Position form. */
export function positionInput(state: PositionFormState) {
  return {
    number: state.number.trim(),
    title: state.title.trim(),
    unitId: state.unitId ?? '',
    jobId: state.jobId,
    establishmentId: state.establishmentId,
    capacity: state.capacity.trim().replace(',', '.'),
    state: state.state,
    overlapUntil: state.overlapUntil || null,
    validFrom: state.validFrom,
    kind: (state.kind === 'correction' ? 'correction' : 'change') as VersionKind,
    reason: state.reason.trim() || null,
  };
}
