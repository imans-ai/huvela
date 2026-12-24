<script setup lang="ts">
import { HuvelaRegion, useHuvelaQuery } from '../../../kernel/screens';

const { t } = useI18n();
const selected = defineModel<string>();
const team = useHuvelaQuery<{ reports: { relationshipId: string; name: string | null }[] }>('/api/huvela/ui/people/team', { isEmpty: team => !team.reports.length });
</script>

<template>
  <HuvelaRegion :query="team">
    <template #default="{ data }">
      <UFormField :label="t('huvela.safetyOccurrences.worker')">
        <USelect
          v-model="selected"
          :items="data.reports.flatMap(report => report.name ? [{ value: report.relationshipId, label: report.name }] : [])"
          class="w-full"
        />
      </UFormField>
    </template>
  </HuvelaRegion>
</template>
