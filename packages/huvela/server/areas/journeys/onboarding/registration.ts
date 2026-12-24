/**
 * What the onboarding group registers at boot, called from its composition file: the subject kinds
 * of its records. Who takes part in a Journey is decided by the entry point (see `standing.ts`).
 */
import { subjectKinds } from '../../../kernel/ids';
import { briefKind, checkInKind, trialReviewKind } from './kinds';

export function registerOnboarding(): void {
  for (const kind of [briefKind, checkInKind, trialReviewKind]) subjectKinds.register(kind, 'journeys');
}
