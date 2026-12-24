<script setup lang="ts">
import { HuvelaRegion, useHuvelaQuery } from '../../../../kernel/screens';
/**
 * Occurrences: triage, investigation, reportability (`/huvela/safety/occurrences`).
 */
definePageMeta({
  layout: 'shell',
  section: 'administration',
  breadcrumb: [{ labelKey: 'huvela.safety.nav.overview', to: '/huvela/safety' }, { labelKey: 'huvela.safety.nav.occurrences' }],
  permission: 'huvela.safety.occurrences_manage',
});

const { t } = useI18n();
const list = useHuvelaQuery<{ id: string; reportedAs: string | null; state: string; on: string }[]>('/api/huvela/ui/safety/occurrences', { isEmpty: rows => !rows.length });
</script>

<template>
  <ImansPage
    id="huvela-safety-occurrences"
    width="full"
  >
    <HuvelaRegion :query="list">
      <template #default="{ data }">
        <ul class="grid gap-4">
          <li
            v-for="row in data"
            :key="row.id"
          >
            <UButton
              :to="`/huvela/safety/occurrences/${row.id}`"
              variant="ghost"
              :label="`${row.on} · ${t(`huvela.safetyOccurrences.states.${row.state}`)} · ${t(row.reportedAs ? `huvela.safetyOccurrences.choices.${row.reportedAs}` : 'huvela.safetyOccurrences.kinds.occupational_disease')}`"
            />
          </li>
        </ul>
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
