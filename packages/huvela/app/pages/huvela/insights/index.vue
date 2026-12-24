<script setup lang="ts">
import { HuvelaRegion, useHuvelaQuery } from '../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  section: 'insights',
  breadcrumb: [{ labelKey: 'huvela.insights.nav.landing' }],
  permission: 'huvela.insights.view',
});

const { t } = useI18n();
const landing = useHuvelaQuery<{ boards: readonly { code: string; labelKey: string }[] }>('/api/huvela/ui/insights');
</script>

<template>
  <ImansPage
    id="huvela-insights"
    width="full"
  >
    <template #intro>
      <ImansPageIntro
        icon="i-lucide-layout-dashboard"
        :title="t('huvela.insights.nav.landing')"
        :description="t('huvela.insights.boards.intro')"
      />
    </template>
    <HuvelaRegion :query="landing">
      <template #default="{ data }">
        <div class="flex flex-wrap gap-3">
          <UButton
            v-for="item in data.boards"
            :key="item.code"
            :to="`/huvela/insights/boards/${item.code}`"
            :label="t(item.labelKey)"
            icon="i-lucide-chart-line"
          />
          <UButton
            to="/huvela/insights/catalogue"
            :label="t('huvela.insights.nav.catalogue')"
            icon="i-lucide-book-open"
            color="neutral"
            variant="outline"
          />
        </div>
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
