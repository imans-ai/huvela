<script setup lang="ts">
import { HuvelaRegion, useHuvelaQuery } from '../../../../kernel/screens';
/**
 * Equity Analyses (`/huvela/compensation/equity`).
 */
definePageMeta({
  layout: 'shell',
  section: 'compensation',
  breadcrumb: [{ labelKey: 'huvela.compensation.nav.overview', to: '/huvela/compensation' }, { labelKey: 'huvela.compensation.nav.equity' }],
  permission: 'huvela.pay_equity.view',
});

const { t } = useI18n();
const runs = useHuvelaQuery<readonly { id: string; title: string; referenceOn: string }[]>('/api/huvela/ui/compensation/equity/runs', {
  isEmpty: rows => rows.length === 0,
});
</script>

<template>
  <ImansPage
    id="huvela-compensation-equity"
    width="full"
  >
    <template #intro>
      <ImansPageIntro
        icon="i-lucide-scale"
        :title="t('huvela.compensation.nav.equity')"
        :description="t('huvela.compensation.equity.indicator')"
      />
    </template>
    <HuvelaRegion :query="runs">
      <template #default="{ data }">
        <ul class="grid gap-3">
          <li
            v-for="row in data"
            :key="row.id"
            class="flex min-h-16 flex-wrap items-center gap-3"
          >
            <UButton
              :to="`/huvela/compensation/equity/runs/${row.id}`"
              :label="row.title"
              variant="outline"
            />
            <span>{{ row.referenceOn }}</span>
          </li>
        </ul>
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
