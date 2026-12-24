/**
 * The Publications group's reads and commands for the screens: one composable per route.
 */
import { type MaybeRefOrGetter, toValue } from 'vue';
import { useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';
import type { AnnouncementDraft, AnnouncementInput, IssuerKind, IssuerView, PlanningView, PublicationCheck, PublicationView } from './types';

const BASE = '/api/huvela/ui/intranet';

/** One announcement for a reader, in their language when it has a variant in it. */
export function usePublication(id: MaybeRefOrGetter<string>, locale: MaybeRefOrGetter<string>) {
  return useHuvelaQuery<PublicationView>(() => `${BASE}/publications/${toValue(id)}`, { query: () => ({ locale: toValue(locale) }) });
}

/** One announcement as its editor shows it. */
export function useAnnouncementDraft(id: MaybeRefOrGetter<string>) {
  return useHuvelaQuery<AnnouncementDraft>(() => `${BASE}/announcements/${toValue(id)}`);
}

/** Whom the current version addresses at a time, and its warnings. */
export function usePublicationCheck(id: MaybeRefOrGetter<string>, at: MaybeRefOrGetter<string | null>) {
  return useHuvelaQuery<PublicationCheck>(() => `${BASE}/announcements/${toValue(id)}/check`, { query: () => ({ at: toValue(at) ?? undefined }) });
}

/** The Issuers the actor speaks for. */
export function useIssuers() {
  return useHuvelaQuery<{ items: IssuerView[] }, IssuerView[]>(`${BASE}/issuers`, { select: response => response.items, isEmpty: items => items.length === 0 });
}

export function usePlanning(window: MaybeRefOrGetter<{ from?: string; to?: string }> = {}) {
  return useHuvelaQuery<PlanningView>(`${BASE}/planning`, { query: () => ({ ...toValue(window) }), isEmpty: view => view.items.length === 0 });
}

export interface IssuerInput {
  readonly kind: IssuerKind;
  readonly referenceId?: string | null;
  readonly name: string;
  readonly reviewAll?: boolean;
}

type Saved = { id: string; version: number };

/** Every announcement and Issuer command the screens send, by route. */
export function useAnnouncementCommands(id: MaybeRefOrGetter<string | null> = null) {
  const one = (path: string) => () => `${BASE}/announcements/${toValue(id) ?? ''}${path}`;
  return {
    create: useHuvelaCommand<AnnouncementInput, Saved>('POST', `${BASE}/announcements`),
    save: useHuvelaCommand<AnnouncementInput, Saved>('PATCH', one('')),
    submit: useHuvelaCommand<Record<string, never>, Saved>('POST', one('/submit')),
    publish: useHuvelaCommand<{ at?: string | null; acknowledged: string[] }, Saved & { lifecycle: string }>('POST', one('/publish')),
    withdraw: useHuvelaCommand<{ reason: string }, Saved>('POST', one('/withdraw')),
    pin: useHuvelaCommand<{ until: string | null }, Saved>('POST', one('/pin')),
    createIssuer: useHuvelaCommand<IssuerInput, IssuerView>('POST', `${BASE}/issuers`),
  };
}

/** A key for one opened create form. */
export function newIdempotencyKey(): string {
  return `intranet:${globalThis.crypto.randomUUID()}`;
}
