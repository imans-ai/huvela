<script setup lang="ts">
import { HuvelaRegion } from '../../kernel/screens';
import ProviderReports from './ProviderReports.vue';
import { useWellbeingList } from './queries';

const { t } = useI18n();
const programmes = useWellbeingList<{ id: string; title: string }>('reported-programmes');
const selected = ref<string>();
</script>

<template>
  <HuvelaRegion
    :query="programmes"
    :empty="{ icon: 'i-lucide-file-chart-column', title: t('huvela.wellbeing.no_reports') }"
  >
    <template #default="{ data }">
      <UFormField
        :label="t('huvela.wellbeing.nav.programmes')"
        class="mb-4"
      >
        <USelectMenu
          v-model="selected"
          :items="data.map((item) => ({ value: item.id, label: item.title }))"
          value-key="value"
        />
      </UFormField>
      <ProviderReports
        v-if="selected"
        :key="selected"
        :programme-id="selected"
      />
    </template>
  </HuvelaRegion>
</template>
