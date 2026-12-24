/**
 * The composables of the `relationships/external` client group: one per read and one per command
 * of its routes, so pages and components never write a path.
 */
import { type MaybeRefOrGetter, toValue } from 'vue';
import { type HuvelaCommand, type HuvelaQuery, useHuvelaCommand, useHuvelaQuery } from '../../../../kernel/screens';
import type {
  ClassificationReview, ClassificationReviews, CoordinatorChoice, Engagement, EngagementDraftPayload, ExternalParties, ExternalParty, ExternalPartyPayload, ExternalPartyRole,
} from './types';

const BASE = '/api/huvela/ui/people';

export interface PartyFilters {
  readonly text: string;
  readonly role: ExternalPartyRole | null;
  readonly includeArchived: boolean;
}

/** The Organization's External Parties, by name, filtered. */
export function useExternalParties(filters: MaybeRefOrGetter<PartyFilters>): HuvelaQuery<ExternalParties> {
  return useHuvelaQuery<ExternalParties>(`${BASE}/external-parties`, {
    query: () => {
      const value = toValue(filters);
      return {
        ...(value.text.trim() ? { text: value.text.trim() } : {}),
        ...(value.role ? { role: value.role } : {}),
        ...(value.includeArchived ? { includeArchived: 'true' } : {}),
      };
    },
    isEmpty: data => data.parties.length === 0,
  });
}

export function useCreateExternalParty(): HuvelaCommand<ExternalPartyPayload, ExternalParty> {
  return useHuvelaCommand<ExternalPartyPayload, ExternalParty>('POST', `${BASE}/external-parties`);
}

export function useChangeExternalParty(id: MaybeRefOrGetter<string>): HuvelaCommand<ExternalPartyPayload, ExternalParty> {
  return useHuvelaCommand<ExternalPartyPayload, ExternalParty>('PUT', () => `${BASE}/external-parties/${toValue(id)}`);
}

export function useArchiveExternalParty(id: MaybeRefOrGetter<string>): HuvelaCommand<{ archived: boolean }, ExternalParty> {
  return useHuvelaCommand<{ archived: boolean }, ExternalParty>('POST', () => `${BASE}/external-parties/${toValue(id)}/archive`);
}

/** The parties of one contract (External Party, supervisor, Contract Coordinator). */
export function useEngagement(relationshipId: MaybeRefOrGetter<string>): HuvelaQuery<Engagement> {
  return useHuvelaQuery<Engagement>(() => `${BASE}/relationships/${toValue(relationshipId)}/engagement`);
}

/** Relationships of a Legal Entity that may coordinate a contract, matching typed words. */
export function useCoordinatorChoices(legalEntityId: MaybeRefOrGetter<string>, text: MaybeRefOrGetter<string>): HuvelaQuery<CoordinatorChoice[]> {
  return useHuvelaQuery<CoordinatorChoice[]>(`${BASE}/relationships/coordinators`, {
    query: () => ({ legalEntityId: toValue(legalEntityId), ...(toValue(text).trim() ? { text: toValue(text).trim() } : {}) }),
    isEmpty: data => data.length === 0,
  });
}

/** Drafts a contractor or an external worker through the core group's route. */
export function useDraftEngagement(): HuvelaCommand<EngagementDraftPayload, { relationship: { id: string } }> {
  return useHuvelaCommand<EngagementDraftPayload, { relationship: { id: string } }>('POST', `${BASE}/relationships`);
}

/** The confidential Classification Reviews of one contract. */
export function useClassificationReviews(relationshipId: MaybeRefOrGetter<string>): HuvelaQuery<ClassificationReviews> {
  return useHuvelaQuery<ClassificationReviews>(() => `${BASE}/relationships/${toValue(relationshipId)}/classification-reviews`, {
    isEmpty: data => data.reviews.length === 0,
  });
}

export type ReviewAnswersPayload = Readonly<Record<string, { answer: 'yes' | 'no' | 'unknown'; note: string | null }>>;

export function useOpenClassificationReview(relationshipId: MaybeRefOrGetter<string>): HuvelaCommand<{ answers: ReviewAnswersPayload }, ClassificationReview> {
  return useHuvelaCommand<{ answers: ReviewAnswersPayload }, ClassificationReview>('POST', () => `${BASE}/relationships/${toValue(relationshipId)}/classification-reviews`);
}

export interface RecordReviewPayload {
  readonly answers: ReviewAnswersPayload;
  readonly conclude: boolean;
  readonly conclusion: string | null;
  readonly outcome: string | null;
  readonly nextReviewOn: string | null;
}

export function useRecordClassificationReview(reviewId: MaybeRefOrGetter<string>): HuvelaCommand<RecordReviewPayload, ClassificationReview> {
  return useHuvelaCommand<RecordReviewPayload, ClassificationReview>('PUT', () => `${BASE}/classification-reviews/${toValue(reviewId)}`);
}
