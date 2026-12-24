<script setup lang="ts">
/**
 * The Reorganizations section of People settings (`/huvela/settings/people`): who approves a
 * Reorganization. Nobody named means HR approves it; a named Person becomes the approver of every
 * plan submitted from then on (a plan already submitted keeps its route). Saves with the version the
 * page read.
 */
import { computed, ref, watch } from 'vue';
import { useApproverSearch } from '../../../../kernel/approvals';
import { HuvelaRegion } from '../../../../kernel/screens';
import { useChangePeopleSetting, useDisplayNames, usePeopleSettings } from '../../identity/persons/queries';

const KEY = 'movements-reorganizations.approver';
const NOBODY = 'nobody';

const { t } = useI18n();
const settings = usePeopleSettings();
const change = useChangePeopleSetting();
const text = ref('');
const matches = useApproverSearch(text);
const chosen = ref<string>(NOBODY);

const setting = computed(() => settings.data?.find(item => item.key === KEY));
const storedId = computed(() => (typeof setting.value?.value === 'string' ? setting.value.value : null));
const names = useDisplayNames(() => (storedId.value ? [storedId.value] : []));

watch(storedId, (value) => {
  chosen.value = value ?? NOBODY;
}, { immediate: true });

const items = computed(() => {
  const found = (matches.data ?? []).map(match => ({ value: match.personId, label: match.displayName }));
  const current = storedId.value && !found.some(item => item.value === storedId.value)
    ? [{ value: storedId.value, label: names.nameOf(storedId.value) ?? t('huvela.people.movements_reorganizations.settings.someone') }]
    : [];
  return [{ value: NOBODY, label: t('huvela.people.movements_reorganizations.settings.hr') }, ...current, ...found];
});

async function save() {
  if (!setting.value) return;
  const value = chosen.value === NOBODY ? null : chosen.value;
  if (await change.run({ key: KEY, value }, { expectedVersion: setting.value.version })) await settings.refresh();
}
</script>

<template>
  <section class="flex flex-col gap-4">
    <ImansSectionHeader
      :title="t('huvela.people.movements_reorganizations.settings.title')"
      :description="t('huvela.people.movements_reorganizations.settings.description')"
    />
    <HuvelaRegion :query="settings">
      <template #default>
        <div class="flex flex-wrap items-end gap-3">
          <UFormField
            name="approver"
            :label="t('huvela.people.movements_reorganizations.settings.approver')"
            :description="t('huvela.people.movements_reorganizations.settings.approver_help')"
          >
            <USelectMenu
              v-model="chosen"
              v-model:search-term="text"
              class="w-full @3xl:w-80"
              value-key="value"
              ignore-filter
              :items="items"
              :placeholder="t('huvela.people.movements_reorganizations.settings.search')"
            />
          </UFormField>
          <UButton
            :label="t('huvela.people.movements_reorganizations.settings.save')"
            color="neutral"
            variant="outline"
            :loading="change.pending"
            @click="save"
          />
        </div>
        <p
          v-if="change.message"
          class="text-sm text-error"
          role="alert"
        >
          {{ change.message }}
        </p>
      </template>
    </HuvelaRegion>
  </section>
</template>
