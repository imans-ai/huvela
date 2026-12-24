<script setup lang="ts">
/**
 * One page of the access log for the list's state, read with the reason the viewer gave: who read
 * whose data, of which class, through which entry point, allowed by which Grant or rule, and why.
 * Values were never stored. The read itself is written to the access log. Mounted only once a
 * reason is given; it reports the total for the page's footer through `v-model:total`, and a row
 * opens through `open`.
 *
 * `view` shows the table, or the same page as a timeline grouped by day; below `@3xl` the timeline
 * is shown whatever the view.
 */
import { computed, watch } from 'vue';
import { type HuvelaListState, HuvelaRegion, HuvelaTable } from '../../kernel/screens';
import { useTimeFormat } from '../../kernel/time';
import EventTimeline from './EventTimeline.vue';
import { type ACCESS_LOG_FILTERS, useAccessLog } from './queries';
import type { TimelineEntry } from './timeline';
import type { ACCESS_KINDS, AccessLogRow } from './types';

const props = withDefaults(defineProps<{
  list: HuvelaListState<typeof ACCESS_LOG_FILTERS>;
  reason: string;
  view?: 'table' | 'timeline';
}>(), { view: 'table' });
const total = defineModel<number>('total', { default: 0 });
const emit = defineEmits<{ open: [row: AccessLogRow] }>();

const { t } = useI18n();
const format = useTimeFormat();
const log = useAccessLog(props.list, () => props.reason);
watch(() => log.data?.total ?? 0, (value) => {
  total.value = value;
}, { immediate: true });

const columns = computed(() => [
  { accessorKey: 'occurredAt', header: t('huvela.governance.access_log.columns.when') },
  { accessorKey: 'actor', header: t('huvela.governance.access_log.columns.reader') },
  { accessorKey: 'persons', header: t('huvela.governance.access_log.columns.persons') },
  { accessorKey: 'dataClass', header: t('huvela.governance.access_log.columns.data') },
  { accessorKey: 'allowedBy', header: t('huvela.governance.access_log.columns.allowed_by') },
]);

const actorOf = (row: AccessLogRow) => row.actorName ?? (row.actorKind === 'machine' ? t('huvela.governance.audit.machine') : row.actorId);
const personsOf = (row: AccessLogRow) => (row.personIds && row.personIds.length > 0
  ? row.personNames.map(name => name ?? t('huvela.governance.unknown_person')).join(', ')
  : t('huvela.governance.access_log.subjects', { count: row.subjectCount }));
const allowedOf = (row: AccessLogRow) => (row.grantId ? t('huvela.governance.access_log.by_grant') : t('huvela.governance.access_log.by_rule', { rule: row.rule ?? '' }));
const dataOf = (row: AccessLogRow) => `${t(`huvela.governance.access_kinds.${row.access}`)} · ${t(`huvela.access.classes.${row.dataClass}`)}`;

const ACCESS_ICONS: Readonly<Record<(typeof ACCESS_KINDS)[number], string>> = {
  read: 'i-lucide-eye',
  download: 'i-lucide-download',
  export: 'i-lucide-file-output',
  link_issued: 'i-lucide-link',
  aggregate: 'i-lucide-chart-column',
};
const entryOf = (row: AccessLogRow): TimelineEntry => ({
  id: row.id,
  at: row.occurredAt,
  icon: ACCESS_ICONS[row.access],
  title: `${actorOf(row)} → ${personsOf(row)}`,
  lines: [
    dataOf(row),
    allowedOf(row),
    ...(row.reason ? [t('huvela.governance.audit.reason', { reason: row.reason })] : []),
  ],
  openLabel: t('huvela.governance.access_log.open_named', { name: actorOf(row), when: format.instant(row.occurredAt) }),
});
function openEntry(rows: readonly AccessLogRow[], id: string): void {
  const row = rows.find(item => item.id === id);
  if (row) emit('open', row);
}

const empty = computed(() => ({
  icon: 'i-lucide-eye',
  title: t('huvela.governance.access_log.empty.title'),
  description: t('huvela.governance.access_log.empty.description'),
}));
</script>

<template>
  <HuvelaRegion
    :query="log"
    :empty="empty"
  >
    <template #default="{ data }">
      <ImansNoResults
        v-if="data.items.length === 0"
        :action-label="t('huvela.governance.list.clear_filters')"
        @clear-filters="list.clear()"
      />
      <template v-else>
        <div :class="view === 'timeline' ? undefined : '@3xl:hidden'">
          <EventTimeline
            :entries="data.items.map(entryOf)"
            :label="t('huvela.governance.timeline.access_log')"
            @open="(id: string) => openEntry(data.items, id)"
          />
        </div>
        <HuvelaTable
          v-if="view === 'table'"
          class="hidden @3xl:block"
          :data="data.items"
          :caption="t('huvela.governance.nav.access_log')"
        >
          <template #table>
            <UTable
              :data="[...data.items]"
              :columns="columns"
              :caption="t('huvela.governance.nav.access_log')"
              :on-select="(_event: Event, row: { original: AccessLogRow }) => emit('open', row.original)"
            >
              <template #occurredAt-cell="{ row }">
                <span class="tabular-nums">{{ format.instant(row.original.occurredAt) }}</span>
              </template>
              <template #actor-cell="{ row }">
                <button
                  type="button"
                  class="rounded-md text-start font-medium text-highlighted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  :aria-label="t('huvela.governance.access_log.open_named', { name: actorOf(row.original), when: format.instant(row.original.occurredAt) })"
                  @click.stop="emit('open', row.original)"
                >
                  {{ actorOf(row.original) }}
                </button>
              </template>
              <template #persons-cell="{ row }">
                {{ personsOf(row.original) }}
              </template>
              <template #dataClass-cell="{ row }">
                {{ dataOf(row.original) }}
              </template>
              <template #allowedBy-cell="{ row }">
                {{ allowedOf(row.original) }}
              </template>
            </UTable>
          </template>
          <template #card="{ row }">
            <button
              type="button"
              class="flex min-h-16 w-full flex-col gap-1 rounded-md text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              :aria-label="t('huvela.governance.access_log.open_named', { name: actorOf(row), when: format.instant(row.occurredAt) })"
              @click="emit('open', row)"
            >
              <span class="font-medium text-highlighted">{{ actorOf(row) }} → {{ personsOf(row) }}</span>
              <span class="text-sm">{{ dataOf(row) }}</span>
              <span class="text-sm text-muted tabular-nums">{{ format.instant(row.occurredAt) }} · {{ allowedOf(row) }}</span>
            </button>
          </template>
        </HuvelaTable>
      </template>
    </template>
  </HuvelaRegion>
</template>
