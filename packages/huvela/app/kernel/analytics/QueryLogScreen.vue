<script setup lang="ts">
import { computed, ref } from 'vue';
import { HuvelaRegion, type ListPage, useHuvelaList, useHuvelaListState } from '../screens';
import { useTimeFormat } from '../time';
import type { StandardScope } from './types';

const kinds = ['evaluate', 'export', 'release_read', 'refusal'] as const;
interface LogRow {
  id: string;
  kind: typeof kinds[number];
  occurredAt: string;
  actorKind: 'user' | 'machine';
  actorId: string;
  actsAsUserId: string | null;
  metric: string | null;
  metricLabelKey: string | null;
  version: number | null;
  tier: string | null;
  scope: StandardScope | null;
  referenceDate: string | null;
  dimensions: string[];
  filters: Record<string, string[]>;
  cellsReturned: number;
  cellsSuppressed: number;
}

const { t, te } = useI18n();
const format = useTimeFormat();
const { q, filters, defaults, filterCount, page, pageSize, pageSizes, clear, query, narrowed } = useHuvelaListState({ filters: { kind: { kind: 'values' }, period: { kind: 'period' } } });
const log = useHuvelaList<ListPage<LogRow>>('/api/huvela/ui/insights/query-log', { query, narrowed });
const filterOpen = ref(false);
const selected = ref<LogRow | null>(null);
const detailOpen = ref(false);
const kindLabel = (kind: LogRow['kind']) => t(`huvela.insights.queryLog.kinds.${kind}`);
const metricLabel = (row: LogRow) => row.metricLabelKey && te(row.metricLabelKey) ? t(row.metricLabelKey) : null;
const actorLabel = (row: LogRow) => t(`huvela.insights.queryLog.${row.actorKind === 'machine' && ['job:huvela.scheduler.tick', 'job:huvela.scheduler.wake'].includes(row.actorId) ? 'scheduler' : row.actorKind}`);
const options = computed(() => kinds.map(value => ({ value, label: kindLabel(value) })));
const show = (row: LogRow) => {
  selected.value = row;
  detailOpen.value = true;
};
</script>

<template>
  <ImansToolbar
    v-model:search="q"
    :filter-count="filterCount"
    @filter="filterOpen = true"
  />
  <HuvelaRegion
    :query="log"
    :empty="{ icon: 'i-lucide-scroll-text', title: t('huvela.insights.queryLog.empty'), description: t('huvela.insights.nav.query_log_description') }"
  >
    <template #default="{ data }">
      <ImansNoResults
        v-if="data.total === 0"
        @clear-filters="clear"
      />
      <ul
        v-else
        class="divide-y divide-default"
      >
        <li
          v-for="row in data.items"
          :key="row.id"
        >
          <button
            type="button"
            class="flex min-h-16 w-full flex-wrap items-center justify-between gap-2 py-3 text-start"
            @click="show(row)"
          >
            <span class="flex min-w-0 flex-col gap-1">
              <span class="break-words font-medium">{{ metricLabel(row) ?? kindLabel(row.kind) }}</span>
              <span class="break-words text-sm text-muted">{{ format.instant(row.occurredAt) }} · {{ actorLabel(row) }}</span>
            </span>
            <UBadge
              :color="row.kind === 'refusal' ? 'warning' : 'neutral'"
              variant="subtle"
              :label="kindLabel(row.kind)"
            />
          </button>
        </li>
      </ul>
      <ImansListFooter
        v-if="data.total > 0"
        v-model:page="page"
        v-model:page-size="pageSize"
        :page-size-options="[...pageSizes]"
        :total="data.total"
      />
    </template>
  </HuvelaRegion>
  <ImansFilterSlideover
    v-model:filters="filters"
    v-model:open="filterOpen"
    :empty-filters="defaults"
    :title="t('huvela.governance.list.filters_title')"
  >
    <template #default="{ draft }">
      <UFormField :label="t('huvela.insights.queryLog.operation')">
        <ImansMultiSelect
          v-model="draft.kind"
          :items="options"
        />
      </UFormField>
      <UFormField :label="t('huvela.insights.queryLog.period')">
        <ImansDateRangePicker
          v-model="draft.period"
          clearable
        />
      </UFormField>
    </template>
  </ImansFilterSlideover>
  <USlideover
    v-model:open="detailOpen"
    :title="selected ? kindLabel(selected.kind) : ''"
  >
    <template #body>
      <dl
        v-if="selected"
        class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-3 break-words text-sm"
      >
        <template
          v-for="[key, value] in [
            ['occurred', format.instant(selected.occurredAt)],
            ['actor', actorLabel(selected)],
            ['actor_id', selected.actorId],
            ['behalf', selected.actsAsUserId],
            ['metric', metricLabel(selected)],
            ['metric_code', selected.metric],
            ['version', selected.version],
            ['tier', selected.tier ? t(`huvela.insights.queryLog.${selected.tier}`) : null],
            ['scope', selected.scope ? `${t(`huvela.insights.queryLog.${selected.scope.kind}`)}${'id' in selected.scope ? ` · ${selected.scope.id}` : ''}` : null],
            ['reference', selected.referenceDate ? format.date(selected.referenceDate) : null],
            ['dimensions', selected.dimensions.join(', ')],
            ['filters', Object.entries(selected.filters).map(([code, values]) => values.length ? `${code}: ${values.join(', ')}` : code).join('; ')],
            ['returned', selected.cellsReturned],
            ['suppressed', selected.cellsSuppressed],
          ]"
          :key="key"
        >
          <dt class="font-medium">
            {{ t(`huvela.insights.queryLog.${key}`) }}
          </dt>
          <dd class="min-w-0 text-muted">
            {{ value === null || value === '' ? '—' : value }}
          </dd>
        </template>
      </dl>
    </template>
  </USlideover>
</template>
