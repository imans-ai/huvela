/**
 * Ports declared by operation group `observations` of the `competencies` area (ADR 0120).
 * Re-exported by the area's `ports.ts`; other modules' composition files register their answers
 * here.
 *
 * - `registerReviewConclusionWatch`: whether a review of a relationship is being concluded, so a
 *   direct assessment is refused meanwhile. For `performance` to answer; absent, a
 *   direct assessment is allowed.
 * - `registerCertificationReader`: the Certifications a set of relationships holds on a date, for
 *   the team matrix's extra columns (shown beside observations as a read of `learning`, never
 *   stored again). For `learning` to answer (`certificationStatus`); absent, the matrix shows no
 *   Certification column and says so.
 */
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import type { LocalDate } from '../../../kernel/time';

export interface ReviewConclusionWatch {
  /** `true` while a review of the relationship is between its Conclusion and its release. */
  concluding(ctx: OperationContext, input: { relationshipId: Id }): Promise<boolean>;
}

/** What a Certification column shows for one relationship: never "met" when unknown. */
export type CertificationState
  = | 'held'
    | 'expiring'
    | 'expired'
    | 'not_held'
    | 'unknown';

export interface HeldCertification {
  readonly relationshipId: Id;
  readonly code: string;
  readonly label: string;
  readonly state: CertificationState;
  readonly validUntil: LocalDate | null;
}

export interface CertificationReader {
  /** Every Certification any of the relationships holds or is required to hold on `date`. */
  heldBy(ctx: OperationContext, input: { relationshipIds: readonly Id[]; date: LocalDate }): Promise<readonly HeldCertification[]>;
}

let conclusionWatch: ReviewConclusionWatch | null = null;
let certificationReader: CertificationReader | null = null;

/** Registers the answer of `performance`; returns the call that removes it (tests). */
export function registerReviewConclusionWatch(watch: ReviewConclusionWatch): () => void {
  conclusionWatch = watch;
  return () => {
    if (conclusionWatch === watch) conclusionWatch = null;
  };
}

/** Registers the answer of `learning`; returns the call that removes it (tests). */
export function registerCertificationReader(reader: CertificationReader): () => void {
  certificationReader = reader;
  return () => {
    if (certificationReader === reader) certificationReader = null;
  };
}

/** The registered watch, if any. Internal to the area. */
export const reviewConclusionWatch = (): ReviewConclusionWatch | null => conclusionWatch;

/** The registered reader, if any. Internal to the area. */
export const registeredCertificationReader = (): CertificationReader | null => certificationReader;
