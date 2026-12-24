/**
 * The profile editor's state and actions, shared by `/huvela/settings/access/profiles/new` and
 * `/profiles/[id]`: the page renders `ProfileEditor` in its body and `ProfileEditorBar` in its
 * footer, both bound to the one `useProfileEditor` it calls.
 *
 * Hidden here: loading the profile and the catalogue as one region; the form and its dirty count
 * (each capability and Data Class counts); read-only for a retired profile or a viewer without
 * `huvela.access.manage`; a default profile's name and description as copy; presets that only fill
 * capabilities and Data Classes and ask before replacing picks made by hand; the coherence issues
 * and their fixes; saving a new profile (once per opened page) or the next version with the
 * version the page was opened on; and the guard on leaving with unsaved changes.
 */
import { type MaybeRefOrGetter, computed, ref, watch } from 'vue';
import { navigateTo, useI18n, useImansConfirm, useImansForm, useImansSession, useImansUnsavedChanges, useToast } from '#imports';
import { type HuvelaQuery, type RegionStatus, useHuvelaCommand } from '../screens';
import {
  type CoherenceIssue, type ProfilePreset, applyFixes, coherence, presetReplacesPicks, profileChangeCount,
} from './catalogue';
import { showFailure, newIdempotencyKey } from './failure';
import { type ProfileDetailRow, type ProfileFormState, type ProfileRow, profileFormState, profileInput, profileName, profileSchema } from './forms';
import { type EditorCatalogue, useCapabilityCatalogue, useProfile } from './queries';

export const PROFILES_PATH = '/huvela/settings/access';

/** What the editor shows once loaded: the profile (null when creating) and the catalogue. */
export interface EditorData {
  readonly profile: ProfileDetailRow | null;
  readonly catalogue: EditorCatalogue;
}

/** Two reads as one region: the first failure, else loading until both have answered. */
function together(profile: HuvelaQuery<ProfileDetailRow> | null, catalogue: HuvelaQuery<EditorCatalogue>): HuvelaQuery<EditorData> {
  const parts = () => (profile ? [profile, catalogue] : [catalogue]);
  const status = computed<RegionStatus>(() => {
    const failed = parts().find(part => part.status === 'error' || part.status === 'not-found' || part.status === 'no-access');
    if (failed) return failed.status;
    return parts().some(part => part.status === 'loading') ? 'loading' : 'ready';
  });
  return {
    get data() {
      if (catalogue.data === undefined || (profile && profile.data === undefined)) return undefined;
      return { profile: profile?.data ?? null, catalogue: catalogue.data };
    },
    get status() {
      return status.value;
    },
    get message() {
      return parts().find(part => part.message !== undefined)?.message;
    },
    refresh: async () => {
      await Promise.all(parts().map(part => part.refresh()));
    },
  };
}

/**
 * The editor of one profile (`id`) or of a new one (`null`). `openHolding` grows each time the
 * picker should open the groups holding the selection again (after a preset).
 */
export function useProfileEditor(id: MaybeRefOrGetter<string> | null) {
  const { t, te } = useI18n();
  const toast = useToast();
  const confirm = useImansConfirm();
  const session = useImansSession();
  const profileQuery = id === null ? null : useProfile(id);
  const catalogueQuery = useCapabilityCatalogue();
  const query = together(profileQuery, catalogueQuery);
  const mode = id === null ? 'create' as const : 'edit' as const;

  const form = useImansForm(profileSchema, profileFormState(null, ''), { countDirty: profileChangeCount });
  const profile = computed(() => profileQuery?.data ?? null);
  const isDefault = computed(() => profile.value?.isDefault ?? false);
  const retired = computed(() => profile.value?.state === 'retired');
  const canManage = computed(() => session.can('huvela.access.manage'));
  const readOnly = computed(() => retired.value || !canManage.value);
  /** A default profile's description is its copy. */
  const description = computed(() => {
    const key = profile.value?.labelKey ? `${profile.value.labelKey}_description` : null;
    return key && te(key) ? t(key) : '';
  });

  watch(profile, (value) => {
    if (value) form.reset(profileFormState(value, profileName(value, t)));
  }, { immediate: true });

  const capabilities = computed(() => catalogueQuery.data?.capabilities ?? []);
  const presets = computed(() => catalogueQuery.data?.presets ?? []);
  const issues = computed(() => coherence(form.state, capabilities.value));

  function fix(fixes: readonly CoherenceIssue[]): void {
    const next = applyFixes(form.state, fixes);
    form.state.capabilities = [...next.capabilities];
    form.state.dataClasses = [...next.dataClasses];
  }

  const lastPreset = ref<ProfilePreset | null>(null);
  const openHolding = ref(0);

  /** Fills capabilities and Data Classes from a preset, asking first when that throws away picks made by hand. */
  async function applyPreset(preset: ProfilePreset): Promise<void> {
    if (readOnly.value) return;
    const name = t(preset.labelKey);
    if (presetReplacesPicks({ mode, current: form.state, preset, lastPreset: lastPreset.value })) {
      const confirmed = await confirm({
        title: t('huvela.access.presets.replace.title', { name }),
        description: t('huvela.access.presets.replace.description', { name }),
        confirmLabel: t('huvela.access.presets.replace.confirm'),
      });
      if (!confirmed) return;
    }
    form.state.capabilities = [...preset.capabilities];
    form.state.dataClasses = [...preset.dataClasses];
    lastPreset.value = preset;
    openHolding.value += 1;
    if (mode === 'edit') toast.add({ title: t('huvela.access.presets.applied', { name }), color: 'info', icon: 'i-lucide-layout-grid' });
  }

  const idempotencyKey = newIdempotencyKey();
  const create = useHuvelaCommand<ReturnType<typeof profileInput>, ProfileRow>('POST', '/api/huvela/ui/access/profiles');
  const version = useHuvelaCommand<ReturnType<typeof profileInput>, ProfileRow>('POST', () => `/api/huvela/ui/access/profiles/${profile.value?.id ?? ''}/versions`);
  const saving = computed(() => create.pending || version.pending);
  /** Set once a new profile is saved, so leaving for the list does not ask. */
  const done = ref(false);

  useImansUnsavedChanges(() => !done.value && !readOnly.value && form.isDirty.value);

  async function save(): Promise<void> {
    if (readOnly.value) return;
    const state: ProfileFormState = form.state;
    if (mode === 'create') {
      const created = await create.run(profileInput(state, false), { idempotencyKey });
      if (!created) {
        showFailure(form, create, Object.keys(form.state));
        return;
      }
      done.value = true;
      toast.add({ title: t('huvela.access.editor.created', { name: profileName(created, t) }), color: 'success', icon: 'i-lucide-check' });
      await navigateTo(PROFILES_PATH);
      return;
    }
    const current = profile.value;
    if (!current) return;
    const saved = await version.run(profileInput(state, current.isDefault), { expectedVersion: current.version });
    if (!saved) {
      showFailure(form, version, Object.keys(form.state));
      return;
    }
    form.markSaved();
    toast.add({ title: t('huvela.access.editor.saved', { name: profileName(saved, t), number: saved.version }), color: 'success', icon: 'i-lucide-check' });
    await profileQuery?.refresh();
  }

  /** Edit: discard the changes, or go back when there are none. Create: go back. */
  function cancel(): void {
    if (mode === 'edit' && form.isDirty.value) {
      form.reset();
      return;
    }
    void navigateTo(PROFILES_PATH);
  }

  return {
    mode,
    query,
    form,
    profile,
    isDefault,
    retired,
    readOnly,
    description,
    capabilities,
    presets,
    issues,
    fix,
    applyPreset,
    openHolding,
    saving,
    save,
    cancel,
  };
}

export type ProfileEditorState = ReturnType<typeof useProfileEditor>;
