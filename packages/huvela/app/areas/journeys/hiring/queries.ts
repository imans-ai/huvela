/**
 * The hiring group's reads and commands for the screens: one composable per route of
 * `/api/huvela/ui/journeys/hiring`.
 */
import { type MaybeRefOrGetter, toValue } from 'vue';
import { useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';
import type { CaseChanged, CaseState, CaseSummary, ClearanceState, CollectionMode, HiringCaseView, MyHiringView, SectionChanged } from './types';

const BASE = '/api/huvela/ui/journeys/hiring';

export interface HiringCaseFilter {
  readonly state?: CaseState | null;
  readonly cleared?: ClearanceState | null;
}

/** HR's list of Hiring Cases, the soonest start first. */
export function useHiringCases(filter: MaybeRefOrGetter<HiringCaseFilter> = {}) {
  return useHuvelaQuery<CaseSummary[]>(BASE, {
    query: () => {
      const value = toValue(filter);
      return { state: value.state ?? undefined, cleared: value.cleared ?? undefined };
    },
    isEmpty: rows => rows.length === 0,
  });
}

/** One Hiring Case for HR. */
export function useHiringCase(caseId: MaybeRefOrGetter<string>) {
  return useHuvelaQuery<HiringCaseView>(() => `${BASE}/${encodeURIComponent(toValue(caseId))}`);
}

/** The hire's own case; empty when the viewer takes part in none. */
export function useMyHiring() {
  return useHuvelaQuery<MyHiringView>(`${BASE}/mine`, { isEmpty: view => view.participant === null });
}

export interface SectionBody {
  readonly caseId: string;
  readonly section: string;
  readonly values: Record<string, string | null>;
}

/** Sending a section: the hire's own route, or HR's assisted entry. */
export function useSubmitSection(mode: CollectionMode) {
  return useHuvelaCommand<SectionBody, SectionChanged>('POST', mode === 'participant' ? `${BASE}/mine/sections` : `${BASE}/sections/submit`);
}

export interface SignatureBody {
  readonly caseId: string;
  readonly kitDocumentId: string;
  readonly signerId: string | null;
  readonly signedDocument: { readonly file: { readonly name: string; readonly content: string }; readonly title: string | null };
  readonly signedOn: string | null;
  readonly witnesses: readonly string[] | null;
  readonly note: string | null;
}

/** Every HR command of a case, by route. */
export function useHiringCommands() {
  return {
    open: useHuvelaCommand<{ personId: string; relationshipId?: string | null }, { caseId: string; state: CaseState; version: number }>('POST', BASE),
    review: useHuvelaCommand<{ caseId: string; section: string; outcome: 'accept' | 'return'; reason: string | null }, SectionChanged>('POST', `${BASE}/sections/review`),
    generateKit: useHuvelaCommand<{ caseId: string }, { caseId: string; generated: string[]; version: number }>('POST', `${BASE}/kit`),
    signature: useHuvelaCommand<SignatureBody, { caseId: string; kitDocumentId: string; state: string; version: number }>('POST', `${BASE}/signatures`),
    formalize: useHuvelaCommand<{ caseId: string }, CaseChanged>('POST', `${BASE}/formalize`),
    cancel: useHuvelaCommand<{ caseId: string; reason: string }, CaseChanged>('POST', `${BASE}/cancel`),
  };
}
