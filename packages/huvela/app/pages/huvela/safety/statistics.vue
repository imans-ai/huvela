<script setup lang="ts">
import { HuvelaRegion, useHuvelaQuery } from '../../../kernel/screens';
import { StructurePicker } from '../../../kernel/structure';
/**
 * Counts, rates, periods (`/huvela/safety/statistics`).
 */
definePageMeta({
  layout: 'shell',
  section: 'administration',
  breadcrumb: [{ labelKey: 'huvela.safety.nav.overview', to: '/huvela/safety' }, { labelKey: 'huvela.safety.nav.statistics' }],
  permission: 'huvela.safety.statistics_view',
});

const { t } = useI18n();
const site = ref('');
const month = ref('');
interface Rate { state: 'available' | 'unavailable'; value?: number }
interface Statistics { frequency: Rate; severity: Rate; total: { occurrences: number; people: number }; definition: { multiplier: number }; revision: number | null }
const report = useHuvelaQuery<Statistics>('/api/huvela/ui/safety/statistics', {
  query: () => ({ establishmentId: site.value || undefined, month: month.value ? `${month.value}-01` : undefined }),
});
</script>

<template>
  <ImansPage
    id="huvela-safety-statistics"
    width="full"
  >
    <div class="grid gap-4">
      <StructurePicker
        v-model="site"
        kind="establishment"
        name="establishmentId"
        :label="t('huvela.safetyProgrammes.establishment')"
      />
      <UFormField :label="t('huvela.safetyProgrammes.month')">
        <UInput
          v-model="month"
          type="month"
        />
      </UFormField>
      <HuvelaRegion
        v-if="site && month"
        :query="report"
      >
        <template #default="{ data }">
          <ul class="grid gap-3">
            <li>{{ t('huvela.safetyProgrammes.occurrences', { count: data.total.occurrences }) }}</li>
            <li>{{ t('huvela.safetyProgrammes.affected', { count: data.total.people }) }}</li>
            <li>{{ t('huvela.safetyProgrammes.frequency') }}: {{ data.frequency.value ?? t('huvela.safetyProgrammes.unavailable') }}</li>
            <li>{{ t('huvela.safetyProgrammes.severity') }}: {{ data.severity.value ?? t('huvela.safetyProgrammes.unavailable') }}</li>
            <li>{{ t('huvela.safetyProgrammes.multiplier', { value: data.definition.multiplier }) }}</li>
            <li v-if="data.revision">
              {{ t('huvela.safetyProgrammes.revision', { value: data.revision }) }}
            </li>
          </ul>
        </template>
      </HuvelaRegion>
    </div>
  </ImansPage>
</template>
