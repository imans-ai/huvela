<script setup lang="ts">
import { HuvelaRegion, useHuvelaQuery } from '../../../kernel/screens';
/**
 * Internal Opportunities (`/huvela/career/opportunities`).
 */
definePageMeta({
  layout: 'shell',
  section: 'talent',
  breadcrumb: [{ labelKey: 'huvela.career.nav.overview', to: '/huvela/career' }, { labelKey: 'huvela.career.nav.opportunities' }],
  permission: 'huvela.career.view',
});

const { t } = useI18n();
const query = useHuvelaQuery<{ id: string; title: string; description: string; startsOn: string; endsOn: string; closesOn: string; release: string }[]>('/api/huvela/ui/career/opportunities', { isEmpty: rows => !rows.length });
</script>

<template>
  <ImansPage
    id="huvela-career-opportunities"
    width="full"
  >
    <HuvelaRegion
      :query="query"
      :empty="{ icon: 'i-lucide-door-open', title: t('huvela.career_opportunities.empty') }"
    >
      <template #default="{ data }">
        <ul class="grid gap-3 @3xl:grid-cols-2">
          <li
            v-for="row in data"
            :key="row.id"
            class="rounded-lg border border-default p-4"
          >
            <h2>{{ row.title }}</h2>
            <p>{{ row.description }}</p>
            <p>{{ t('huvela.career_opportunities.closes', { date: row.closesOn }) }}</p>
            <p>{{ t(`huvela.career_opportunities.release_policy.${row.release}`) }}</p>
          </li>
        </ul>
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
