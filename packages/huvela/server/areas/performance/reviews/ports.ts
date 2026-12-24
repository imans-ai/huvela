/**
 * Ports declared by operation group `reviews` of the `performance` area (pack ports, ports other
 * modules implement, registries). Re-exported by the area's `ports.ts`.
 */
import type { Context } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import type { Instant, LocalDate } from '../../../kernel/time';
import type { Placement } from '../calibration/domain/matrix';
import type { RatingOutcome } from '../cycles/schema';
import type { LocalizedText } from '../templates/common';

type RecognitionSource = (ctx: Context, input: { personId: Id; period: { from: LocalDate; to: LocalDate } }) => Promise<readonly { id: Id; givenAt: Instant; author: string | null; excerpt: string | null }[]>;
let recognitionSource: RecognitionSource | undefined;

export function registerReviewRecognition(source: RecognitionSource): void {
  recognitionSource = source;
}

export async function reviewRecognition(ctx: Context, input: Parameters<RecognitionSource>[1]) {
  return await recognitionSource?.(ctx, input) ?? [];
}

export interface ReleasedResult {
  readonly reviewId: Id;
  readonly cycleId: Id;
  readonly assessmentPeriod: { readonly from: LocalDate; readonly to: LocalDate };
  readonly resultVersionId: Id;
  readonly sourceRef: Id;
  readonly outcome: RatingOutcome;
  readonly band: { readonly code: string; readonly rank: number; readonly label: LocalizedText } | null;
  readonly scaleVersion: Id | null;
  readonly scaleVersionId: Id | null;
  readonly scaleFamily: string | null;
  readonly source: 'decided' | 'calibrated' | 'amended';
  readonly releasedAt: Instant;
  readonly contested: boolean;
  readonly supersededBy: Id | null;
}

export interface ResultUseInput {
  readonly resultVersionId: Id;
  readonly consumer: string;
  readonly purpose: string;
  readonly reference: { readonly kind: string; readonly id: Id };
}

export interface PerformanceResults {
  releasedResults(ctx: Context, input: { readonly relationshipIds: readonly Id[]; readonly trial?: { readonly termEnd: LocalDate; readonly sequence: number } } & ({ readonly asOf: Instant; readonly cycleId?: never } | { readonly asOf?: never; readonly cycleId: Id })): Promise<ReadonlyMap<Id, ReleasedResult | null>>;
  recordUse(ctx: Context, input: ResultUseInput): Promise<{ readonly resultVersionId: Id; readonly recorded: boolean }>;
  talentPlacements(ctx: Context, input: { readonly relationshipIds: readonly Id[] }): Promise<ReadonlyMap<Id, { readonly resultVersionId: Id; readonly matrixId: Id; readonly placement: Placement; readonly asOf: LocalDate }>>;
}
