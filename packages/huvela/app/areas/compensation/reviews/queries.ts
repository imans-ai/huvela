/**
 * The reviews group's composables: its reads. Exported by the group's client entry; the components
 * of this folder import them from here.
 */
import { type MaybeRefOrGetter, toValue } from 'vue';
import { type HuvelaQuery, useHuvelaQuery } from '../../../kernel/screens';
import type { LetterView, PayReviewRequestView, PopulationPreview, RequestState, ReviewDetail, ReviewRowView, ReviewSummary, WorksheetView } from './model';

const BASE = '/api/huvela/ui/compensation';

export function useReviews(): HuvelaQuery<readonly ReviewSummary[]> {
  return useHuvelaQuery<readonly ReviewSummary[]>(`${BASE}/reviews`, { isEmpty: rows => rows.length === 0 });
}

export function useReview(id: MaybeRefOrGetter<string>): HuvelaQuery<ReviewDetail> {
  return useHuvelaQuery<ReviewDetail>(() => `${BASE}/reviews/${toValue(id)}`);
}

export function useReviewRows(id: MaybeRefOrGetter<string>): HuvelaQuery<readonly ReviewRowView[]> {
  return useHuvelaQuery<readonly ReviewRowView[]>(() => `${BASE}/reviews/${toValue(id)}/rows`, { isEmpty: rows => rows.length === 0 });
}

export function usePopulationPreview(id: MaybeRefOrGetter<string>): HuvelaQuery<PopulationPreview> {
  return useHuvelaQuery<PopulationPreview>(() => `${BASE}/reviews/${toValue(id)}/preview`, { isEmpty: view => view.rows.length === 0 && view.hidden === 0 });
}

export function useReviewLetters(id: MaybeRefOrGetter<string>): HuvelaQuery<readonly LetterView[]> {
  return useHuvelaQuery<readonly LetterView[]>(() => `${BASE}/reviews/${toValue(id)}/letters`, { isEmpty: rows => rows.length === 0 });
}

export function useWorksheet(reviewId: MaybeRefOrGetter<string>): HuvelaQuery<WorksheetView> {
  return useHuvelaQuery<WorksheetView>(() => `${BASE}/team/reviews/${toValue(reviewId)}`, { isEmpty: view => view.rows.length === 0 });
}

export function useMyWorksheets(): HuvelaQuery<readonly ReviewSummary[]> {
  return useHuvelaQuery<readonly ReviewSummary[]>(`${BASE}/team/reviews`, { isEmpty: rows => rows.length === 0 });
}

export function useReviewRequests(states: MaybeRefOrGetter<readonly RequestState[]> = []): HuvelaQuery<readonly PayReviewRequestView[]> {
  return useHuvelaQuery<readonly PayReviewRequestView[]>(`${BASE}/pay-review-requests`, {
    query: () => {
      const value = toValue(states);
      return { states: value.length > 0 ? value.join(',') : undefined };
    },
    isEmpty: rows => rows.length === 0,
  });
}
