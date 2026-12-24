/**
 * Ports declared by operation group `evaluation` of the `recruiting` area. Re-exported by the
 * area's `ports.ts`.
 *
 * - `recruiting.availability` (`registerAvailability`): whether each interviewer is unavailable
 *   during an Interview's interval. Answered by `time-off` from the composition root; it says only
 *   "unavailable in this interval", never why. With nothing registered every interviewer's
 *   availability is `unknown`.
 */
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import type { Instant } from '../../../kernel/time';

export type Availability = 'available' | 'unavailable' | 'unknown';

export const ASSESSMENT_STATUSES = ['requested', 'completed', 'expired'] as const;
export type AssessmentStatus = (typeof ASSESSMENT_STATUSES)[number];
export interface AssessmentResult {
  readonly status: AssessmentStatus;
  readonly documentId?: Id | null;
}

export interface AssessmentProvider {
  readonly code: string;
  result(ctx: OperationContext, input: { readonly candidacyId: Id; readonly reference: string }): Promise<AssessmentResult>;
}

const assessmentProviders = new Map<string, AssessmentProvider>();
export function registerAssessmentProvider(provider: AssessmentProvider): () => void {
  if (provider.code === 'manual' || assessmentProviders.has(provider.code)) throw new Error(`Duplicate assessment provider: ${provider.code}`);
  assessmentProviders.set(provider.code, provider);
  return () => {
    assessmentProviders.delete(provider.code);
  };
}

export const assessmentProvider = (code: string) => assessmentProviders.get(code);

export interface AvailabilityPort {
  /** For each Person of `personIds`, whether they are away during `[from, to)`; a Person left out is `unknown`. */
  availability(ctx: OperationContext, input: { readonly personIds: readonly Id[]; readonly from: Instant; readonly to: Instant }): Promise<ReadonlyMap<Id, 'available' | 'unavailable'>>;
}

let port: AvailabilityPort | null = null;

/** Registers who answers `recruiting.availability`; returns its unregistration, for tests. */
export function registerAvailability(answering: AvailabilityPort): () => void {
  port = answering;
  return () => {
    if (port === answering) port = null;
  };
}

/** Each Person's availability during the interval; `unknown` for everyone while nobody answers. */
export async function availabilityOf(ctx: OperationContext, input: { readonly personIds: readonly Id[]; readonly from: Instant; readonly to: Instant }): Promise<ReadonlyMap<Id, Availability>> {
  const answered = port === null || input.personIds.length === 0 ? new Map<Id, 'available' | 'unavailable'>() : await port.availability(ctx, input);
  return new Map(input.personIds.map(personId => [personId, answered.get(personId) ?? 'unknown']));
}
