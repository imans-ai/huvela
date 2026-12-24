/**
 * The composables of the `identity/persons` client group: one per read and one per command of its
 * routes, so pages and tabs never write a path.
 */
import { type MaybeRefOrGetter, computed, toValue } from 'vue';
import { type HuvelaCommand, type HuvelaQuery, type QueryParams, useHuvelaCommand, useHuvelaQuery } from '../../../../kernel/screens';
import {
  type CivilIdentity, type DuplicateCandidate, type Identifier, type Identifiers, type NamePurpose, type PeopleList, type PeopleSetting,
  type PersonRecord, type Schemes, filtersParam,
} from './types';

const BASE = '/api/huvela/ui/people';

export interface PeopleListQuery {
  readonly text: string;
  readonly worklist: string | null;
  readonly filters: Readonly<Record<string, string>>;
  readonly sort: 'name' | 'created';
  readonly direction: 'asc' | 'desc';
  readonly page: number;
  readonly pageSize: number;
}

/** A page of the specialist people list; reads again whenever the query changes. */
export function usePeopleList(query: MaybeRefOrGetter<PeopleListQuery>): HuvelaQuery<PeopleList> {
  return useHuvelaQuery<PeopleList>(`${BASE}/persons`, {
    query: () => {
      const value = toValue(query);
      const params: Record<string, string | number> = { sort: value.sort, direction: value.direction, page: value.page, pageSize: value.pageSize };
      if (value.text.trim()) params.text = value.text.trim();
      if (value.worklist) params.worklist = value.worklist;
      const filters = filtersParam(value.filters);
      if (filters) params.filters = filters;
      return params as QueryParams;
    },
    // "Nothing yet" only when nothing narrows the list; otherwise it is the list's own no-results.
    isEmpty: (data) => {
      const value = toValue(query);
      return data.total === 0 && !value.text.trim() && !value.worklist && !filtersParam(value.filters);
    },
  });
}

export function usePersonRecord(personId: MaybeRefOrGetter<string>): HuvelaQuery<PersonRecord> {
  return useHuvelaQuery<PersonRecord>(() => `${BASE}/persons/${toValue(personId)}`);
}

export function useCivilIdentity(personId: MaybeRefOrGetter<string>, on: MaybeRefOrGetter<string | null>): HuvelaQuery<CivilIdentity> {
  return useHuvelaQuery<CivilIdentity>(() => `${BASE}/persons/${toValue(personId)}/civil-identity`, {
    query: () => ({ includeSuperseded: 'true', ...(toValue(on) ? { on: toValue(on)! } : {}) }),
  });
}

export function useIdentifiers(personId: MaybeRefOrGetter<string>): HuvelaQuery<Identifiers> {
  return useHuvelaQuery<Identifiers>(() => `${BASE}/persons/${toValue(personId)}/identifiers`, { isEmpty: data => data.items.length === 0 });
}

export function useIdentifierSchemes(country: MaybeRefOrGetter<string | null>): HuvelaQuery<Schemes> {
  return useHuvelaQuery<Schemes>(`${BASE}/schemes`, { query: () => (toValue(country) ? { country: toValue(country)! } : {}) });
}

export function useDuplicateCandidates(personId: MaybeRefOrGetter<string>): HuvelaQuery<readonly DuplicateCandidate[]> {
  return useHuvelaQuery<{ candidates: readonly DuplicateCandidate[] }, readonly DuplicateCandidate[]>(() => `${BASE}/persons/${toValue(personId)}/duplicates`, {
    select: response => response.candidates,
    isEmpty: candidates => candidates.length === 0,
  });
}

export function usePeopleSettings(): HuvelaQuery<readonly PeopleSetting[]> {
  return useHuvelaQuery<readonly PeopleSetting[]>(`${BASE}/settings`);
}

/**
 * Display names of Persons for one purpose (default `everyday`), for chips and lists of other
 * modules. The legal name is never served here.
 */
export function useDisplayNames(personIds: MaybeRefOrGetter<readonly string[]>, purpose: NamePurpose = 'everyday') {
  const query = useHuvelaQuery<{ names: Readonly<Record<string, string>>; restricted?: readonly string[]; photoUrls?: Readonly<Record<string, string>> }>(`${BASE}/names`, {
    query: () => ({ ids: [...new Set(toValue(personIds))].sort().join(','), purpose }),
  });
  const names = computed<Readonly<Record<string, string>>>(() => query.data?.names ?? {});
  /** Persons a Visibility Restriction hides from this viewer: show the placeholder, never a name. */
  const restricted = computed<ReadonlySet<string>>(() => new Set(query.data?.restricted ?? []));
  return { query, names, nameOf: (id: string) => names.value[id] ?? null, photoOf: (id: string) => query.data?.photoUrls?.[id] ?? null, isRestricted: (id: string) => restricted.value.has(id) };
}

export interface CivilIdentityPayload {
  readonly legalName: string;
  readonly givenNames: string | null;
  readonly familyNames: string | null;
  readonly socialName: string | null;
  readonly socialGivenNames: string | null;
  readonly socialFamilyNames: string | null;
  readonly sex: string | null;
  readonly maritalStatus: string | null;
  readonly nationalities: readonly string[];
  readonly educationLevel: string | null;
  readonly birthDate: string | null;
  readonly birthPlace: string | null;
  readonly birthCountry: string | null;
  readonly parentNames: readonly string[];
}

export interface IdentifierPayload {
  readonly scheme: string;
  readonly issuingCountry: string | null;
  readonly value: string;
  readonly validFrom: string | null;
  readonly validTo: string | null;
  readonly verified?: boolean;
}

export function useCreatePerson(): HuvelaCommand<{ civilIdentity: CivilIdentityPayload & { from?: string | null }; identifiers: readonly IdentifierPayload[] }, { id: string; displayName: string }> {
  return useHuvelaCommand<{ civilIdentity: CivilIdentityPayload & { from?: string | null }; identifiers: readonly IdentifierPayload[] }, { id: string; displayName: string }>('POST', `${BASE}/persons`);
}

export function useChangeCivilIdentity(personId: MaybeRefOrGetter<string>): HuvelaCommand<{ kind: 'change' | 'correction'; from: string; values: CivilIdentityPayload; reason: string | null }, CivilIdentity> {
  return useHuvelaCommand<{ kind: 'change' | 'correction'; from: string; values: CivilIdentityPayload; reason: string | null }, CivilIdentity>('POST', () => `${BASE}/persons/${toValue(personId)}/civil-identity`);
}

export function useAddIdentifier(personId: MaybeRefOrGetter<string>): HuvelaCommand<IdentifierPayload, Identifier> {
  return useHuvelaCommand<IdentifierPayload, Identifier>('POST', () => `${BASE}/persons/${toValue(personId)}/identifiers`);
}

export function useVerifyIdentifier(id: MaybeRefOrGetter<string>): HuvelaCommand<Record<string, never>, Identifier> {
  return useHuvelaCommand<Record<string, never>, Identifier>('POST', () => `${BASE}/identifiers/${toValue(id)}/verify`);
}

export function useEndIdentifier(id: MaybeRefOrGetter<string>): HuvelaCommand<{ on: string; reason: string | null }, Identifier> {
  return useHuvelaCommand<{ on: string; reason: string | null }, Identifier>('POST', () => `${BASE}/identifiers/${toValue(id)}/end`);
}

export function useCorrectIdentifier(id: MaybeRefOrGetter<string>): HuvelaCommand<{ value: string; reason: string }, Identifier> {
  return useHuvelaCommand<{ value: string; reason: string }, Identifier>('POST', () => `${BASE}/identifiers/${toValue(id)}/correct`);
}

export function useDraftDuplicates(): HuvelaCommand<{ draft: { legalName: string; socialName: string | null; birthDate: string | null } }, { candidates: readonly DuplicateCandidate[] }> {
  return useHuvelaCommand<{ draft: { legalName: string; socialName: string | null; birthDate: string | null } }, { candidates: readonly DuplicateCandidate[] }>('POST', `${BASE}/duplicates`);
}

export function useChangePeopleSetting(): HuvelaCommand<{ key: string; value: unknown }, PeopleSetting> {
  return useHuvelaCommand<{ key: string; value: unknown }, PeopleSetting>('PUT', `${BASE}/settings`);
}
