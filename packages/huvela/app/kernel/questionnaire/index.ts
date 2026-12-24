/**
 * Client entry point of the `questionnaire` kernel module: the Respondent's side of the engine.
 * Never imports `server/` (ADR 0010); the wire types mirror its routes (`answers.ts`).
 *
 * - `useMyAdmissions()`: the viewer's Questionnaires waiting for an answer (For me).
 * - `useAdmission(id)`: one of them, with its questions.
 * - `useSubmitAnswers(id)`: sends the answers, once.
 * - `QuestionnaireRenderer`: the form that answers a Questionnaire, every item type included;
 *   Person questions search through the admission's people search.
 * - `promiseKeys(admission)`: the copy of the promise shown before the questions, which names the
 *   protocol of an anonymous questionnaire (survey or rater group).
 */
import { type MaybeRefOrGetter, toValue } from 'vue';
import { type HuvelaCommand, type HuvelaQuery, useHuvelaCommand, useHuvelaQuery } from '../screens';
import type { AdmissionSummary, AdmissionToAnswer, IdentityMode } from './answers';

export { NOT_APPLICABLE, localized, promiseKeys, refusedItems } from './answers';
export type { AdmissionSummary, AdmissionToAnswer, DefinitionView, FormAnswer, IdentityMode, LocalizedText, PersonOption, Protocol, QuestionView } from './answers';
export { default as QuestionnaireRenderer } from './QuestionnaireRenderer.vue';

const BASE = '/api/huvela/ui/questionnaire/admissions';

/** The viewer's admissions that wait for an answer. */
export function useMyAdmissions(): HuvelaQuery<readonly AdmissionSummary[]> {
  return useHuvelaQuery<readonly AdmissionSummary[]>(BASE, { isEmpty: items => items.length === 0 });
}

/** One of the viewer's admissions, with its questions. Another person's is "not found". */
export function useAdmission(id: MaybeRefOrGetter<string>): HuvelaQuery<AdmissionToAnswer> {
  return useHuvelaQuery<AdmissionToAnswer>(() => `${BASE}/${encodeURIComponent(toValue(id))}`);
}

/** Sends the viewer's answers to one admission. */
export function useSubmitAnswers(id: MaybeRefOrGetter<string>): HuvelaCommand<{ answers: Record<string, unknown> }, { admissionId: string; identityMode: IdentityMode }> {
  return useHuvelaCommand('POST', () => `${BASE}/${encodeURIComponent(toValue(id))}/answers`);
}

/** The icon of each identity mode, used beside its label. */
export const IDENTITY_MODE_ICONS: Readonly<Record<IdentityMode, string>> = {
  identified: 'i-lucide-user-round',
  confidential: 'i-lucide-lock-keyhole',
  anonymous: 'i-lucide-venetian-mask',
};
