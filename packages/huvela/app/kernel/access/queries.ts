/**
 * The access module's composables: its reads, the gate, and the end actions every list offers.
 * Exported by the module's client entry (`./index.ts`); the components of this folder import them
 * from here.
 */
import { type MaybeRefOrGetter, computed, ref, toValue } from 'vue';
import { useAppConfig, useI18n, useImansConfirm, useImansSession, useToast } from '#imports';
import { type HuvelaQuery, type ListFilterSpec, type ListPage, type ListReadState, useHuvelaCommand, useHuvelaList, useHuvelaQuery } from '../screens';
import { type Capability, type CatalogueResponse, type ManifestPermission, type ProfilePreset, buildCatalogue, copyName } from './catalogue';
import {
  type GrantDetailRow, type GrantPage, type LinkRow, type MyAccess, type PersonMatch, type ProfileDetailRow, type ProfileRow,
  type SeenUserRow, mayUse, profileName, stageOpens,
} from './forms';
import { type GrantListState, grantSearchParams, narrowed, profileMatches } from './grant-list';
import { newIdempotencyKey } from './failure';

const BASE = '/api/huvela/ui/access';

/** Every Access Profile, defaults first. */
export function useProfiles(): HuvelaQuery<readonly ProfileRow[]> {
  return useHuvelaQuery<readonly ProfileRow[]>(`${BASE}/profiles`, { isEmpty: rows => rows.length === 0 });
}

/** One Access Profile with every version. */
export function useProfile(id: MaybeRefOrGetter<string>): HuvelaQuery<ProfileDetailRow> {
  return useHuvelaQuery<ProfileDetailRow>(() => `${BASE}/profiles/${toValue(id)}`);
}

/** What the profile editor picks from: the capabilities with their Manifest labels and groups, and the presets. */
export interface EditorCatalogue {
  readonly capabilities: readonly Capability[];
  readonly presets: readonly ProfilePreset[];
}

/**
 * The capability catalogue joined with the Manifest the app holds: every capability by its label
 * and group (a code with no Manifest entry by its code, under its owner's group), what it needs,
 * and the default profiles as presets.
 */
export function useCapabilityCatalogue(): HuvelaQuery<EditorCatalogue> {
  const { te } = useI18n();
  const appConfig = useAppConfig();
  const permissions = computed<ManifestPermission[]>(() => (appConfig.imansApps ?? []).flatMap(app => app.permissions ?? [])
    .map(permission => ({ code: String(permission.code), labelKey: permission.labelKey, group: permission.group })));
  return useHuvelaQuery<CatalogueResponse, EditorCatalogue>(`${BASE}/catalogue`, {
    select: response => ({ capabilities: buildCatalogue(response, permissions.value, key => te(key)), presets: response.presets }),
  });
}

/**
 * One page of the Grants list for a list state: the search also matches the profiles whose name,
 * as the viewer reads it, holds the text (a default profile's name is copy, which the server does
 * not hold). `isEmpty` is an Organization with no Grant at all; a search or filter matching
 * nothing is the page's `no-results`.
 */
export function useGrantPage(state: MaybeRefOrGetter<GrantListState>, profiles: MaybeRefOrGetter<readonly ProfileRow[]>): HuvelaQuery<GrantPage> {
  const { t } = useI18n();
  return useHuvelaQuery<GrantPage>(`${BASE}/grants`, {
    query: () => {
      const value = toValue(state);
      return grantSearchParams(value, profileMatches(toValue(profiles), value.q, profile => profileName(profile, t)));
    },
    isEmpty: page => page.total === 0 && !narrowed(toValue(state)),
  });
}

/** One Grant, read-only, with who gave it and when. */
export function useGrantDetail(id: MaybeRefOrGetter<string>): HuvelaQuery<GrantDetailRow> {
  return useHuvelaQuery<GrantDetailRow>(() => `${BASE}/grants/${toValue(id)}`);
}

/**
 * The row menu's changes to a profile: a copy of its current version as a new profile of the
 * Organization's own, under the next free "(copy)" name, and its retirement after a confirmation.
 * Each tells the outcome in a toast and resolves the changed profile (undefined when it did not happen).
 */
export function useProfileActions() {
  const { t } = useI18n();
  const confirm = useImansConfirm();
  const toast = useToast();
  const target = ref('');
  const duplicate = useHuvelaCommand<{ name: string }, ProfileRow>('POST', () => `${BASE}/profiles/${target.value}/duplicate`);
  const retire = useHuvelaCommand<Record<string, never>, ProfileRow>('POST', () => `${BASE}/profiles/${target.value}/retire`);

  function failed(message: string | undefined): undefined {
    toast.add({ title: message, color: 'error', icon: 'i-lucide-circle-alert' });
    return undefined;
  }

  return {
    get pending() {
      return duplicate.pending || retire.pending;
    },
    async duplicate(profile: ProfileRow, all: readonly ProfileRow[]): Promise<ProfileRow | undefined> {
      const name = copyName(
        profileName(profile, t),
        new Set(all.map(item => profileName(item, t))),
        (base, n) => (n === undefined ? t('huvela.access.profiles.duplicate.copy_name', { name: base }) : t('huvela.access.profiles.duplicate.copy_name_numbered', { name: base, n })),
      );
      target.value = profile.id;
      const copy = await duplicate.run({ name }, { idempotencyKey: newIdempotencyKey() });
      if (!copy) return failed(duplicate.message);
      toast.add({ title: t('huvela.access.profiles.duplicate.done', { name }), color: 'success', icon: 'i-lucide-copy' });
      return copy;
    },
    async retire(profile: ProfileRow): Promise<ProfileRow | undefined> {
      const name = profileName(profile, t);
      const confirmed = await confirm({
        title: t('huvela.access.profiles.retire.title', { name }),
        description: t('huvela.access.profiles.retire.description'),
        confirmLabel: t('huvela.access.profiles.retire.confirm'),
        destructive: true,
      });
      if (!confirmed) return undefined;
      target.value = profile.id;
      const retired = await retire.run({}, { expectedVersion: profile.version });
      if (!retired) return failed(retire.message);
      toast.add({ title: t('huvela.access.profiles.retire.done', { name }), color: 'success', icon: 'i-lucide-check' });
      return retired;
    },
  };
}

/** The links between Host Users and Persons in force. */
export function useLinks(): HuvelaQuery<readonly LinkRow[]> {
  return useHuvelaQuery<readonly LinkRow[]>(`${BASE}/links`, { isEmpty: rows => rows.length === 0 });
}

/** The Host Users Huvela has seen sign in. */
export function useSeenUsers(): HuvelaQuery<readonly SeenUserRow[]> {
  return useHuvelaQuery<readonly SeenUserRow[]>(`${BASE}/users`, { isEmpty: rows => rows.length === 0 });
}

/** The filters of the users list: linked to a Person or not, holding Grants or not. */
export const USER_FILTERS = {
  linked: { kind: 'values' },
  grants: { kind: 'values' },
} as const satisfies ListFilterSpec;

/** One page of the Host Users Huvela has seen sign in, for a list state; the search matches name, e-mail and the linked Person. */
export function useUserSearch(list: ListReadState): HuvelaQuery<ListPage<SeenUserRow>> {
  return useHuvelaList<ListPage<SeenUserRow>>(`${BASE}/users/search`, list);
}

/** A user's current Grants (scheduled or in force), for the user's detail. */
export function useUserGrants(userId: MaybeRefOrGetter<string>): HuvelaQuery<GrantPage> {
  return useHuvelaQuery<GrantPage>(`${BASE}/grants`, {
    query: () => ({ userId: toValue(userId), pageSize: 100 }),
    isEmpty: page => page.total === 0,
  });
}

/** Persons matching a name, for the link form (two letters at least). */
export function usePeopleSearch(text: MaybeRefOrGetter<string>): HuvelaQuery<readonly PersonMatch[]> {
  return useHuvelaQuery<readonly PersonMatch[]>(`${BASE}/people`, {
    query: () => ({ text: toValue(text).trim() }),
    isEmpty: rows => rows.length === 0,
  });
}

/**
 * The gate of the screens: the viewer's own access (their link, Actor Stage, Grants, the first
 * claim), `mayUse(capability)`, which hides what would surely be empty, and `mayOpen(permission)`,
 * the Host Permission and the viewer's stage, for navigation rows (a pre-hire or a former worker
 * sees only what their stage opens; until the access has loaded only the Permission counts). Every
 * record is still decided by the server.
 */
export function useAccess() {
  const session = useImansSession();
  const query = useHuvelaQuery<MyAccess>(`${BASE}/me`);
  const access = computed(() => query.data);
  return {
    query,
    access,
    mayUse: (capability: string) => mayUse(access.value, capability, code => session.can(code as `${string}.${string}.${string}`)),
    mayOpen: (permission: string) => session.can(permission as `${string}.${string}.${string}`) && (access.value === undefined || stageOpens(access.value, permission)),
  };
}

/**
 * Ends one record (a Grant, a break-glass or a link) after a yes/no confirmation, with an optional
 * reason; tells the outcome in a toast and resolves `true` once it is done.
 */
export function useEnd(record: 'grants' | 'break-glass' | 'links') {
  const { t } = useI18n();
  const confirm = useImansConfirm();
  const toast = useToast();
  const target = ref('');
  const command = useHuvelaCommand<{ reason?: string }, unknown>('POST', () => `${BASE}/${record}/${target.value}/end`);

  /** `params` adds to `{ name }` in the copy: a Grant's `profile`. */
  async function run(row: { id: string; version: number }, name: string, params: Record<string, string> = {}): Promise<boolean> {
    const copy = { ...params, name };
    const confirmed = await confirm({
      title: t(`huvela.access.end.${record}.title`, copy),
      description: t(`huvela.access.end.${record}.description`, copy),
      confirmLabel: t(`huvela.access.end.${record}.confirm`),
      destructive: true,
    });
    if (!confirmed) return false;
    target.value = row.id;
    const done = await command.run({}, { expectedVersion: row.version });
    if (done === undefined && command.failure) {
      toast.add({ title: command.message, color: 'error', icon: 'i-lucide-circle-alert' });
      return false;
    }
    toast.add({ title: t(`huvela.access.end.${record}.done`, copy), color: 'success', icon: 'i-lucide-check' });
    return true;
  }

  return {
    get pending() {
      return command.pending;
    },
    run,
  };
}
