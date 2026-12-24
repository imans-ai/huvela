<script setup lang="ts">
import { useFilings } from '../../../../areas/obligations';
import { HuvelaRegion } from '../../../../kernel/screens';
/**
 * Filing Requirements with revisions, dispatches, responses and impacts
 * (`/huvela/obligations/filings`).
 */
definePageMeta({
  layout: 'shell',
  section: 'administration',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.administration' }, { labelKey: 'huvela.obligations.nav.filings' }],
  permission: 'huvela.obligations.view',
});

const { t } = useI18n();
const query = useFilings();
</script>

<template>
  <ImansPage
    id="huvela-obligations-filings"
    width="full"
  >
    <HuvelaRegion :query="query">
      <template #default="{ data }">
        <ul class="space-y-3">
          <li
            v-for="row in data"
            :key="row.id"
          >
            <ULink
              v-if="row.filing"
              :to="`/huvela/obligations/filings/${row.filing.id}`"
            >
              {{ row.labelKey ? t(row.labelKey) : row.name }} · {{ row.personName ?? row.periodReference ?? row.eventType }}
            </ULink>
            <p>{{ row.dueOn }} · {{ t(`huvela.obligations.filing_flow.${row.filing?.authority ?? 'unknown'}`) }}</p>
          </li>
        </ul>
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
