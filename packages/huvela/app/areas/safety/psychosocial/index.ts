/**
 * Operation group `psychosocial` of the `safety` area, client side: its composables and components,
 * re-exported by the area's client entry (`app/areas/safety/index.ts`). Never imports `server/`.
 */
import { useHuvelaQuery } from '../../../kernel/screens';

export { default as AssessmentForm } from './AssessmentForm.vue';
export { default as AssessmentWorkflow } from './AssessmentWorkflow.vue';

export const psychosocialCopy = 'huvela.safety.psychosocial';
export const psychosocialUrl = '/api/huvela/ui/safety/psychosocial';

export interface AssessmentRow {
  id: string;
  title: string;
  state: 'planned' | 'collecting' | 'analysing' | 'concluded';
  method: 'survey' | 'qualitative';
  version: number;
}

export interface ReleasedSummary {
  text: string;
  releasedAt: string;
  actionIds: string[];
}

export interface Finding { factor: string; level: string }

export interface AssessmentDetail extends AssessmentRow {
  instrumentTitle: string | null;
  minimum: number | null;
  groups: { id: string; label: string }[];
  results: { groupId: string; participation: { percent: number } | { from: number; to: number } | null; factors: Record<string, { value: string; percent: number }[]> }[];
  evidence: { id: string; kind: string; referenceId: string; referenceKey: string }[];
  conclusions: (Finding & { id: string; basis: string; professional: string })[];
  summary: ReleasedSummary | null;
}

export function useAssessments(summary = false) {
  return useHuvelaQuery<AssessmentRow[]>(`${psychosocialUrl}${summary ? '-summaries' : ''}`, { isEmpty: items => items.length === 0 });
}

export function useAssessment(id: () => string) {
  return useHuvelaQuery<AssessmentDetail>(() => `${psychosocialUrl}-detail?assessmentId=${encodeURIComponent(id())}`);
}

export function useAssessmentSummary(id: () => string) {
  return useHuvelaQuery<AssessmentRow & { summary: ReleasedSummary; conclusions: Finding[] }>(() => `${psychosocialUrl}-summary?assessmentId=${encodeURIComponent(id())}`);
}
