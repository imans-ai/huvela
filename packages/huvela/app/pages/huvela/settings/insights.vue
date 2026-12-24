<script setup lang="ts">
import { computed, ref } from 'vue';
import { HuvelaRegion, useHuvelaCommand, useHuvelaQuery, watchScreenData } from '../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  section: 'settings',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.settings', to: '/huvela/settings' }, { labelKey: 'huvela.insights.nav.settings' }],
  permission: 'huvela.insights.configure',
});

const { t } = useI18n();
const copy = 'huvela.insights.absence.settings';
const endpoint = '/api/huvela/ui/insights/settings';
type View = { graceDays: number; version: number };
const query = useHuvelaQuery<View>(endpoint);
const save = useHuvelaCommand<{ graceDays: number }, View>('PUT', endpoint);
const days = ref('');
const value = computed(() => /^\d+$/.test(days.value) ? Number(days.value) : null);
const changed = computed(() => value.value !== null && value.value <= 27 && value.value !== query.data?.graceDays);
watchScreenData(() => query.data, (data) => {
  if (data) days.value = String(data.graceDays);
});

async function submit() {
  if (!query.data || value.value === null || !changed.value) return;
  if (await save.run({ graceDays: value.value }, { expectedVersion: query.data.version })) await query.refresh();
}
</script>

<template>
  <ImansPage
    id="huvela-settings-insights"
    width="medium"
  >
    <HuvelaRegion :query="query">
      <form
        class="flex flex-col gap-4"
        @submit.prevent="submit"
      >
        <ImansSectionHeader :title="t(`${copy}.title`)" />
        <ImansFormError
          v-if="save.message"
          :message="save.message"
        />
        <UFormField
          name="graceDays"
          :label="t(`${copy}.days`)"
          :help="t(`${copy}.help`)"
        >
          <UInput
            v-model="days"
            inputmode="numeric"
          />
        </UFormField>
        <UButton
          type="submit"
          class="self-start"
          :disabled="!changed"
          :loading="save.pending"
          :label="t(`${copy}.save`)"
        />
      </form>
    </HuvelaRegion>
  </ImansPage>
</template>
