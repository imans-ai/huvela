<script setup lang="ts">
import { ref } from 'vue';
import { TalentPanel, useCycles } from '../../../areas/performance';

definePageMeta({
  layout: 'shell',
  section: 'talent',
  breadcrumb: [{ labelKey: 'huvela.performance.nav.overview', to: '/huvela/performance' }, { labelKey: 'huvela.performance.nav.talent' }],
  permission: 'huvela.talent.read',
});

const { t } = useI18n();
const cycles = useCycles();
const cycle = ref<string>();
</script>

<template>
  <ImansPage
    id="huvela-performance-talent"
    width="full"
  >
    <div class="flex flex-col gap-6">
      <UFormField :label="t('huvela.performance.calibration.cycle')">
        <USelect
          v-model="cycle"
          :placeholder="t('huvela.performance.calibration.all_cycles')"
          :items="[{ value: 'all', label: t('huvela.performance.calibration.all_cycles') }, ...(cycles.data ?? []).map(item => ({ value: item.id, label: item.name }))]"
        />
      </UFormField>
      <TalentPanel :cycle-id="cycle === 'all' ? undefined : cycle" />
    </div>
  </ImansPage>
</template>
