/**
 * The composables of the `relationships/core` client group: one per read and one per command of its
 * routes, so the tab, the forms and the cells never write a path.
 */
import { type MaybeRefOrGetter, toValue } from 'vue';
import { type HuvelaCommand, type HuvelaQuery, useHuvelaCommand, useHuvelaQuery } from '../../../../kernel/screens';
import type { DraftOptions, DraftResult, Employment, HandoverOptions, HandoverView, RelationshipKind, RelationshipSummary } from './types';

const BASE = '/api/huvela/ui/people';

/** A Person's relationships the viewer may see, with status, contract terms and their history (the relationship facts of the screens). */
export function useRelationshipFacts(personId: MaybeRefOrGetter<string>, on: MaybeRefOrGetter<string | null> = null): HuvelaQuery<Employment> {
  return useHuvelaQuery<Employment>(() => `${BASE}/persons/${toValue(personId)}/employment`, {
    query: () => (toValue(on) ? { on: toValue(on)! } : {}),
    isEmpty: data => data.relationships.length === 0,
  });
}

/** What the draft form offers in a Legal Entity (categories and contract types per kind). */
export function useDraftOptions(legalEntityId: MaybeRefOrGetter<string>): HuvelaQuery<DraftOptions> {
  return useHuvelaQuery<DraftOptions>(`${BASE}/relationships/options`, {
    // Without a Legal Entity yet, the server answers for the Organization's first one.
    query: () => (toValue(legalEntityId) ? { legalEntityId: toValue(legalEntityId) } : {}),
  });
}

export interface DraftPayload {
  readonly personId: string;
  readonly legalEntityId: string;
  readonly kind: RelationshipKind;
  readonly start: string;
  readonly contractTerms: {
    readonly category: string | null;
    readonly contractType: 'indefinite' | 'fixed_term';
    readonly contractSubtype: string | null;
    readonly plannedEnd: string | null;
    readonly weeklyHours: string | null;
    readonly fullTimeEquivalent: string | null;
  };
  /** The values of the other fact groups the hire carries, by fact-group code. */
  readonly facts?: Readonly<Record<string, unknown>>;
  readonly workEmail: string | null;
  readonly workPhone: string | null;
}

export function useDraftRelationship(): HuvelaCommand<DraftPayload, DraftResult> {
  return useHuvelaCommand<DraftPayload, DraftResult>('POST', `${BASE}/relationships`);
}

export function useConfirmRelationship(id: MaybeRefOrGetter<string>): HuvelaCommand<{ registrationNumber: string | null }, { relationship: RelationshipSummary }> {
  return useHuvelaCommand<{ registrationNumber: string | null }, { relationship: RelationshipSummary }>('POST', () => `${BASE}/relationships/${toValue(id)}/confirm`);
}

export function useCancelRelationship(id: MaybeRefOrGetter<string>): HuvelaCommand<{ reason: string }, RelationshipSummary> {
  return useHuvelaCommand<{ reason: string }, RelationshipSummary>('POST', () => `${BASE}/relationships/${toValue(id)}/cancel`);
}

export function useCorrectRegistrationNumber(id: MaybeRefOrGetter<string>): HuvelaCommand<{ registrationNumber: string; reason: string }, RelationshipSummary> {
  return useHuvelaCommand<{ registrationNumber: string; reason: string }, RelationshipSummary>('POST', () => `${BASE}/relationships/${toValue(id)}/registration-number`);
}

export function useChangeWorkContact(id: MaybeRefOrGetter<string>): HuvelaCommand<{ workEmail: string | null; workPhone: string | null }, RelationshipSummary> {
  return useHuvelaCommand<{ workEmail: string | null; workPhone: string | null }, RelationshipSummary>('PUT', () => `${BASE}/relationships/${toValue(id)}/work-contact`);
}

/** Whether `journeys` takes over the new-person page and the termination step. */
export function useHandoverOptions(): HuvelaQuery<HandoverOptions> {
  return useHuvelaQuery<HandoverOptions>(`${BASE}/handover`);
}

/** Opens a Hiring Case in `journeys` for a Person just created. */
export function useHandOverHiring(personId: MaybeRefOrGetter<string>): HuvelaCommand<Record<string, never>, HandoverView> {
  return useHuvelaCommand<Record<string, never>, HandoverView>('POST', () => `${BASE}/persons/${toValue(personId)}/hiring`);
}
