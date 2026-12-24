<script setup lang="ts">
/**
 * The Directory section of People settings (`/huvela/settings/people`): how far the Directory and
 * the org chart reach (the whole Organization, or only the Legal Entities each person works for)
 * and which kinds of relationship are listed besides employees, interns and officers (external
 * workers by default, contractors not). Each change saves at once, with the version the page read.
 */
import { computed } from 'vue';
import { HuvelaRegion } from '../../../kernel/screens';
import { useChangePeopleSetting, usePeopleSettings } from '../identity/persons/queries';
import { DIRECTORY_SCOPE, DIRECTORY_SCOPES, type DirectoryScope, LISTED_KINDS } from './types';

const { t } = useI18n();
const settings = usePeopleSettings();
const change = useChangePeopleSetting();

const settingOf = (key: string) => settings.data?.find(item => item.key === key);
const scope = computed<DirectoryScope>(() => (settingOf(DIRECTORY_SCOPE)?.value as DirectoryScope | undefined) ?? 'organization');
const kinds = computed(() => (settingOf(LISTED_KINDS)?.value as { external_worker: boolean; contractor: boolean } | undefined) ?? { external_worker: true, contractor: false });
const scopeItems = computed(() => DIRECTORY_SCOPES.map(value => ({
  value,
  label: t(`huvela.people.directory.settings.scopes.${value}`),
  description: t(`huvela.people.directory.settings.scopes.${value}_help`),
})));

async function save(key: string, value: unknown) {
  const setting = settingOf(key);
  if (!setting) return;
  if (await change.run({ key, value }, { expectedVersion: setting.version })) await settings.refresh();
}

const setScope = (value: string | number | undefined) => save(DIRECTORY_SCOPE, value === 'legal_entity' ? 'legal_entity' : 'organization');
const setKind = (kind: 'external_worker' | 'contractor', listed: boolean) => save(LISTED_KINDS, { ...kinds.value, [kind]: listed });
</script>

<template>
  <section class="flex flex-col gap-4">
    <ImansSectionHeader
      :title="t('huvela.people.directory.settings.title')"
      :description="t('huvela.people.directory.settings.description')"
    />
    <HuvelaRegion :query="settings">
      <template #default>
        <div class="flex flex-col gap-6">
          <URadioGroup
            :model-value="scope"
            :legend="t('huvela.people.directory.settings.scope')"
            :items="scopeItems"
            :disabled="change.pending"
            @update:model-value="setScope"
          />
          <fieldset class="flex flex-col gap-3">
            <legend class="mb-2 text-sm font-medium text-highlighted">
              {{ t('huvela.people.directory.settings.listed_kinds') }}
            </legend>
            <p class="text-sm text-muted">
              {{ t('huvela.people.directory.settings.listed_kinds_help') }}
            </p>
            <USwitch
              :model-value="kinds.external_worker"
              :label="t('huvela.people.directory.settings.list_external_workers')"
              :loading="change.pending"
              @update:model-value="(value: boolean) => setKind('external_worker', value)"
            />
            <USwitch
              :model-value="kinds.contractor"
              :label="t('huvela.people.directory.settings.list_contractors')"
              :loading="change.pending"
              @update:model-value="(value: boolean) => setKind('contractor', value)"
            />
          </fieldset>
          <p
            v-if="change.message"
            class="text-sm text-error"
            role="alert"
          >
            {{ change.message }}
          </p>
        </div>
      </template>
    </HuvelaRegion>
  </section>
</template>
