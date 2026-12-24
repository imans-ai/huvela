/**
 * The preview token of a write about absences: a digest of what the write depends on, so a
 * retroactive write carries the token of the preview its author saw and fails when anything moved
 * since. Internal to the group.
 */
import { createHash } from 'node:crypto';
import type { Id } from '../../../kernel/ids';
import type { DateInterval } from './domain/segments';

export interface PreviewState {
  readonly action: string;
  readonly relationshipId: Id;
  /** The absence written, with its version; `null` for a new one. */
  readonly absence: { readonly id: Id; readonly version: number } | null;
  /** The relationship's believed segments the write was planned against. */
  readonly segmentIds: readonly Id[];
  readonly touched: DateInterval;
}

/** The token of a state; the order of the segment ids does not matter. */
export function previewToken(state: PreviewState): string {
  const canonical = {
    action: state.action,
    relationshipId: state.relationshipId,
    absence: state.absence ? `${state.absence.id}@${state.absence.version}` : null,
    segments: [...state.segmentIds].sort(),
    touched: { from: state.touched.from, to: state.touched.to },
  };
  return createHash('sha256').update(JSON.stringify(canonical)).digest('hex').slice(0, 32);
}
