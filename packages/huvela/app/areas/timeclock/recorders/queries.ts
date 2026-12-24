/** The recorders group's composables: the Recorders list and the chain check. */
import { type MaybeRefOrGetter, toValue } from 'vue';
import { type HuvelaCommand, type HuvelaQuery, useHuvelaCommand, useHuvelaQuery, useScreensFetch } from '../../../kernel/screens';

export interface RecorderView {
  readonly id: string;
  readonly legalEntityId: string;
  readonly legalEntityName: string;
  readonly establishmentId: string | null;
  readonly name: string;
  readonly kind: 'builtin' | 'external_device' | 'external_program';
  readonly state: 'active' | 'suspended' | 'suspended_claim' | 'closed';
  readonly classification: { readonly code: string; readonly labelKey: string; readonly formal: boolean; readonly receiptNoticeKey: string } | null;
  readonly precisionSeconds: number;
  readonly externalIdentity: { readonly maker: string | null; readonly model: string | null; readonly serial: string | null; readonly program: string | null } | null;
  /** The collective agreement clause that backs a REP-A, with the agreement's registration. */
  readonly backing: { readonly kind: 'collective_agreement'; readonly agreementId: string; readonly clauseId: string; readonly reference: string | null } | null;
  readonly lastSequence: number;
  readonly lastRecordedAt: string | null;
  readonly version: number;
}

export type ChainCheck
  = | { readonly valid: true; readonly checked: number; readonly head: { readonly sequence: number; readonly hash: string } | null; readonly recorderId: string }
    | { readonly valid: false; readonly sequence: number; readonly problem: 'gap' | 'broken_link' | 'altered'; readonly recorderId: string };

/** Every Recorder of the Organization. */
export function useRecorders(): HuvelaQuery<readonly RecorderView[]> {
  return useHuvelaQuery<{ items: readonly RecorderView[] }, readonly RecorderView[]>('/api/huvela/ui/timeclock/recorders', {
    select: response => response.items,
    isEmpty: items => items.length === 0,
  });
}

/** One Recorder, read from the list (a Recorder is not personal data and an Organization has few); `null` when there is none with the id. */
export function useRecorder(recorderId: MaybeRefOrGetter<string>): HuvelaQuery<RecorderView | null> {
  return useHuvelaQuery<{ items: readonly RecorderView[] }, RecorderView | null>('/api/huvela/ui/timeclock/recorders', {
    select: response => response.items.find(item => item.id === toValue(recorderId)) ?? null,
    isEmpty: recorder => recorder === null,
  });
}

/** Checks one Recorder's own chain on demand. */
export function useChainCheck() {
  const fetcher = useScreensFetch();
  return (recorderId: string) => fetcher(`/api/huvela/ui/timeclock/recorders/${recorderId}/verify`) as Promise<ChainCheck>;
}

/** One classification the pack offers, and what it needs before a Recorder may have it. */
export interface ClassificationOption {
  readonly code: string;
  readonly labelKey: string;
  readonly formal: boolean;
  readonly needsBacking: boolean;
  readonly backing: 'program_registration' | 'collective_agreement' | null;
}

export interface RecorderOptions {
  readonly classifications: readonly ClassificationOption[];
  readonly agreementClauses: readonly { readonly agreementId: string; readonly clauseId: string; readonly agreementTitle: string; readonly clauseLabel: string; readonly reference: string | null }[];
  readonly readsFiles: boolean;
}

/** What the form that adds an external Recorder offers at a Legal Entity (and Establishment). */
export function useRecorderOptions(place: MaybeRefOrGetter<{ legalEntityId: string; establishmentId: string }>): HuvelaQuery<RecorderOptions> {
  return useHuvelaQuery<RecorderOptions>('/api/huvela/ui/timeclock/recorder-options', {
    query: () => {
      const value = toValue(place);
      return { legalEntityId: value.legalEntityId, ...(value.establishmentId ? { establishmentId: value.establishmentId } : {}) };
    },
  });
}

export interface AddRecorderInput {
  readonly legalEntityId: string;
  readonly establishmentId: string | null;
  readonly kind: 'external_device' | 'external_program';
  readonly name: string;
  readonly classification: string | null;
  readonly externalIdentity: { readonly maker: string | null; readonly model: string | null; readonly serial: string | null; readonly program: string | null } | null;
  readonly backing: { readonly agreementId: string; readonly clauseId: string } | null;
}

/** Adds an external Recorder. */
export function useAddRecorder(): HuvelaCommand<AddRecorderInput, RecorderView> {
  return useHuvelaCommand<AddRecorderInput, RecorderView>('POST', '/api/huvela/ui/timeclock/recorders');
}
