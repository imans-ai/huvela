/**
 * The assessments area's reads and commands. Exported by the client entry (`./index.ts`); the
 * components of this folder import them from here.
 */
import { type MaybeRefOrGetter, toValue } from 'vue';
import { type HuvelaQuery, useHuvelaCommand, useHuvelaQuery, useScreensFetch } from '../../kernel/screens';
import type {
  ApplicationToAnswer, CampaignView, CatalogueEntry, InstrumentView, MyApplication, MyResultView, NoticeView, ProfessionalView, SharedResultView, SharedWithMe,
  WorklistEntry,
} from './model';

const BASE = '/api/huvela/ui/assessments';

/** What the viewer may take, and why not. */
export function useAssessmentCatalogue(): HuvelaQuery<readonly CatalogueEntry[]> {
  return useHuvelaQuery<readonly CatalogueEntry[]>(`${BASE}/catalogue`, { isEmpty: rows => rows.length === 0 });
}

/** The viewer's Applications with their results, newest first. */
export function useMyApplications(): HuvelaQuery<readonly MyApplication[]> {
  return useHuvelaQuery<readonly MyApplication[]>(`${BASE}/applications`, { isEmpty: rows => rows.length === 0 });
}

/** The items of one of the viewer's Applications, with the saved draft. */
export function useApplicationToAnswer(applicationId: MaybeRefOrGetter<string>): HuvelaQuery<ApplicationToAnswer> {
  return useHuvelaQuery<ApplicationToAnswer>(() => `${BASE}/applications/${toValue(applicationId)}`);
}

/** One of the viewer's results. */
export function useMyResult(resultId: MaybeRefOrGetter<string>): HuvelaQuery<MyResultView> {
  return useHuvelaQuery<MyResultView>(() => `${BASE}/results/${toValue(resultId)}`);
}

/** The results shared with the viewer that are open today. */
export function useSharedWithMe(): HuvelaQuery<readonly SharedWithMe[]> {
  return useHuvelaQuery<readonly SharedWithMe[]>(`${BASE}/shared`, { isEmpty: rows => rows.length === 0 });
}

/** One result shared with the viewer; every read is recorded and shown to its Person. */
export function useSharedResult(shareId: MaybeRefOrGetter<string>): HuvelaQuery<SharedResultView> {
  return useHuvelaQuery<SharedResultView>(() => `${BASE}/shared/${toValue(shareId)}`);
}

/** The administration list with each instrument's gates. */
export function useInstruments(): HuvelaQuery<readonly InstrumentView[]> {
  return useHuvelaQuery<readonly InstrumentView[]>(`${BASE}/instruments`, { isEmpty: rows => rows.length === 0 });
}

/** The instruments with their gates, as a professional reads them to classify one. */
export function useProfessionalInstruments(): HuvelaQuery<readonly InstrumentView[]> {
  return useHuvelaQuery<readonly InstrumentView[]>(`${BASE}/professional/instruments`, { isEmpty: rows => rows.length === 0 });
}

/** Every campaign with its totals only. */
export function useCampaigns(): HuvelaQuery<readonly CampaignView[]> {
  return useHuvelaQuery<readonly CampaignView[]>(`${BASE}/campaigns`, { isEmpty: rows => rows.length === 0 });
}

/** The registered professionals. */
export function useProfessionals(): HuvelaQuery<readonly ProfessionalView[]> {
  return useHuvelaQuery<readonly ProfessionalView[]>(`${BASE}/professionals`, { isEmpty: rows => rows.length === 0 });
}

/** The Applications the viewer applies as a professional. */
export function useProfessionalWorklist(): HuvelaQuery<readonly WorklistEntry[]> {
  return useHuvelaQuery<readonly WorklistEntry[]>(`${BASE}/professional/worklist`, { isEmpty: rows => rows.length === 0 });
}

/** A command of the area on a path read when it runs (an id in the path), relative to the area's API. */
export function useAssessmentAction<I, O>(method: 'POST' | 'PUT' | 'DELETE', path: MaybeRefOrGetter<string>) {
  return useHuvelaCommand<I, O>(method, () => `${BASE}/${toValue(path)}`);
}

/** Reads the notice of an instrument in a locale (the hash `start` and `accept` send back). */
export function useNoticeReader(): (input: { instrumentId: string; locale: string; applicationId?: string | null }) => Promise<NoticeView> {
  const fetcher = useScreensFetch();
  return async input => fetcher(`${BASE}/notice`, {
    query: { instrumentId: input.instrumentId, locale: input.locale, ...(input.applicationId ? { applicationId: input.applicationId } : {}) },
  }) as Promise<NoticeView>;
}
