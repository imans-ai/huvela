<script setup lang="ts">
import { HuvelaRegion, useHuvelaCommand, useHuvelaQuery } from '../../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  section: 'insights',
  breadcrumb: [{ labelKey: 'huvela.insights.nav.landing', to: '/huvela/insights' }, { labelKey: 'huvela.insights.nav.alerts', to: '/huvela/insights/alerts' }, { labelKey: 'huvela.insights.breadcrumbs.alert' }],
  permission: 'huvela.insights.view',
});

const { t } = useI18n();
const copy = 'huvela.insights.alerts';
const route = useRoute();
const endpoint = () => `/api/huvela/ui/insights/alerts/${String(route.params.id)}`;
interface Detail {
  version: number;
  condition: string;
  handling: string;
  firings: { id: string; periodEnd: string; resultId: string }[];
}
const rule = useHuvelaQuery<Detail>(endpoint);
const command = useHuvelaCommand<{ action: 'acknowledge' | 'snooze' }, { id: string }>('POST', () => `${endpoint()}/handling`);
async function handle(action: 'acknowledge' | 'snooze', expectedVersion: number) {
  if (await command.run({ action }, { expectedVersion, idempotencyKey: crypto.randomUUID() })) await rule.refresh();
}
</script>

<template>
  <ImansPage
    id="huvela-insights-alerts-id"
    width="full"
  >
    <HuvelaRegion :query="rule">
      <template #default="{ data }">
        <ImansSectionHeader :title="t(`${copy}.conditions.${data.condition}`)" />
        <p>{{ t(`${copy}.handling.${data.handling}`) }}</p>
        <div
          v-if="data.condition === 'firing'"
          class="flex flex-wrap gap-2"
        >
          <UButton
            variant="outline"
            :loading="command.pending"
            @click="handle('acknowledge', data.version)"
          >
            {{ t(`${copy}.acknowledge`) }}
          </UButton>
          <UButton
            variant="outline"
            :loading="command.pending"
            @click="handle('snooze', data.version)"
          >
            {{ t(`${copy}.snooze`) }}
          </UButton>
        </div>
        <ImansSectionHeader :title="t(`${copy}.firings`)" />
        <ul>
          <li
            v-for="item in data.firings"
            :key="item.id"
          >
            <UButton
              variant="link"
              :to="`/huvela/insights/results/${item.resultId}`"
            >
              {{ item.periodEnd }}
            </UButton>
          </li>
        </ul>
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
