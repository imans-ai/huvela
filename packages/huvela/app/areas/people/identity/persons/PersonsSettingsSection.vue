<script setup lang="ts">
/**
 * The Persons section of People settings (`/huvela/settings/people`): whether new Persons get a
 * Person Code, and, where the Organization's pack lets it choose, which identifier scheme is
 * primary and unique. Each change saves at once, with the version the page read.
 */
import { computed } from 'vue';
import { HuvelaRegion } from '../../../../kernel/screens';
import { useChangePeopleSetting, useIdentifierSchemes, usePeopleSettings } from './queries';
import type { PeopleSetting } from './types';

const PERSON_CODE = 'identity-persons.person_code';
const PRIMARY_SCHEME = 'identity-persons.primary_scheme';
const NONE = '__none__';

const { t } = useI18n();
const settings = usePeopleSettings();
const schemes = useIdentifierSchemes(null);
const change = useChangePeopleSetting();

const settingOf = (key: string): PeopleSetting | undefined => settings.data?.find(item => item.key === key);
const personCode = computed(() => settingOf(PERSON_CODE)?.value === true);
const primary = computed(() => (settingOf(PRIMARY_SCHEME)?.value as string | null | undefined) ?? NONE);
const schemeItems = computed(() => [
  { value: NONE, label: t('huvela.people.identity_persons.settings.no_primary') },
  ...(schemes.data?.schemes ?? []).map(scheme => ({ value: scheme.code, label: t(scheme.labelKey) })),
]);

async function save(key: string, value: unknown) {
  const setting = settingOf(key);
  if (!setting) return;
  if (await change.run({ key, value }, { expectedVersion: setting.version })) await settings.refresh();
}
</script>

<template>
  <section class="flex flex-col gap-4">
    <ImansSectionHeader
      :title="t('huvela.people.identity_persons.settings.title')"
      :description="t('huvela.people.identity_persons.settings.description')"
    />
    <HuvelaRegion :query="settings">
      <template #default>
        <div class="flex flex-col gap-6">
          <USwitch
            :model-value="personCode"
            :label="t('huvela.people.identity_persons.settings.person_code')"
            :description="t('huvela.people.identity_persons.settings.person_code_help')"
            :loading="change.pending"
            @update:model-value="value => save(PERSON_CODE, value)"
          />
          <UFormField
            v-if="schemes.data?.organizationChoosesPrimary"
            :label="t('huvela.people.identity_persons.settings.primary_scheme')"
            :description="t('huvela.people.identity_persons.settings.primary_scheme_help')"
          >
            <USelect
              :model-value="primary"
              class="w-full @3xl:w-80"
              :items="schemeItems"
              @update:model-value="value => save(PRIMARY_SCHEME, value === NONE ? null : value)"
            />
          </UFormField>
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
