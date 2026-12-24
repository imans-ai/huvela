/**
 * The Read Confirmation's reads and commands for the screens. Every read goes through
 * `useHuvelaQuery`, so `HuvelaRegion` renders its states; every change through `useHuvelaCommand`.
 */
import { type MaybeRefOrGetter, toValue } from 'vue';
import { useI18n } from '#imports';
import { type HuvelaQuery, useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';
import type { PublicationView } from '../publications/types';
import type { FollowUpSettingsView, FollowUpView, MyConfirmationsView, PrintableNotice, ReadershipView, TeamConfirmationsView } from './types';

const BASE = '/api/huvela/ui/intranet';

/** What I was asked to confirm, what I confirmed, and attestations about me. */
export function useMyConfirmations(): HuvelaQuery<MyConfirmationsView> {
  const { locale } = useI18n();
  return useHuvelaQuery<MyConfirmationsView>(`${BASE}/me/confirmations`, {
    query: () => ({ locale: locale.value }),
    isEmpty: view => view.pending.length === 0 && view.done.length === 0 && view.attestations.length === 0,
  });
}

/** The announcements my current direct reports were asked to confirm. */
export function useTeamAnnouncements(): HuvelaQuery<TeamConfirmationsView> {
  const { locale } = useI18n();
  return useHuvelaQuery<TeamConfirmationsView>(`${BASE}/team/confirmations`, {
    query: () => ({ locale: locale.value }),
    isEmpty: view => view.announcements.length === 0,
  });
}

/** The line manager's Follow-up List of one announcement. */
export function useTeamFollowUp(publicationId: MaybeRefOrGetter<string>): HuvelaQuery<FollowUpView | null> {
  const { locale } = useI18n();
  return useHuvelaQuery<TeamConfirmationsView, FollowUpView | null>(`${BASE}/team/confirmations`, {
    query: () => ({ publicationId: toValue(publicationId), locale: locale.value }),
    select: view => view.list,
  });
}

/** The publishing team's Follow-up List of one announcement, within the Grant population. */
export function usePublisherFollowUp(publicationId: MaybeRefOrGetter<string>): HuvelaQuery<FollowUpView> {
  const { locale } = useI18n();
  return useHuvelaQuery<FollowUpView>(() => `${BASE}/confirmations/${toValue(publicationId)}`, { query: () => ({ locale: locale.value }) });
}

/** Readership aggregates of one announcement. */
export function useReadership(publicationId: MaybeRefOrGetter<string>): HuvelaQuery<ReadershipView> {
  const { locale } = useI18n();
  return useHuvelaQuery<ReadershipView>(() => `${BASE}/readership/${toValue(publicationId)}`, { query: () => ({ locale: locale.value }) });
}

/** The printable notice of a common-area announcement. */
export function usePrintableNotice(publicationId: MaybeRefOrGetter<string>): HuvelaQuery<PrintableNotice> {
  const { locale } = useI18n();
  return useHuvelaQuery<PrintableNotice>(() => `${BASE}/publications/${toValue(publicationId)}/notice`, { query: () => ({ locale: locale.value }) });
}

/** "Show opened detail" for the Organization and each Legal Entity. */
export function useFollowUpSettings(): HuvelaQuery<FollowUpSettingsView> {
  return useHuvelaQuery<FollowUpSettingsView>(`${BASE}/settings/follow-up`);
}

/** Opening the full view: the only thing that counts as opening an announcement. */
export function useOpenAnnouncement(publicationId: MaybeRefOrGetter<string>) {
  return useHuvelaCommand<{ locale: string; noticeShown: boolean }, { publication: PublicationView; recorded: boolean }>('POST', () => `${BASE}/publications/${toValue(publicationId)}/open`);
}

export function useConfirmReading(publicationId: MaybeRefOrGetter<string>) {
  return useHuvelaCommand<{ version: number; variant: string; locale: string }, { state: 'confirmed'; version: number }>('POST', () => `${BASE}/confirmations/${toValue(publicationId)}/confirm`);
}

export function useRemindPending(publicationId: MaybeRefOrGetter<string>) {
  return useHuvelaCommand<Record<string, never>, { reminded: number }>('POST', () => `${BASE}/confirmations/${toValue(publicationId)}/remind`);
}

export interface AttestationBody {
  readonly publicationId: string;
  readonly heldOn: string;
  readonly place: string | null;
  readonly locale: string;
  readonly personIds: readonly string[];
}

export function useRecordAttestation() {
  return useHuvelaCommand<AttestationBody, { id: string; attested: number }>('POST', `${BASE}/attestations`);
}

export function useDisputeAttestation(id: MaybeRefOrGetter<string>) {
  return useHuvelaCommand<{ text: string }, { id: string; version: number }>('POST', () => `${BASE}/attestations/${toValue(id)}/dispute`);
}

export function useSetFollowUpDetail() {
  return useHuvelaCommand<{ legalEntityId: string | null; shown: boolean }, { shown: boolean; version: number }>('POST', `${BASE}/settings/follow-up`);
}
