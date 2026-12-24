<script setup lang="ts">
/**
 * The shared view of Action Plans (ADR 0172), for a page to embed: every plan the viewer may see,
 * of every Origin Kind or of the `origins` given, with other areas' actions (safety's) beside them
 * by summary. The list grammar: search by title or owner, a filter slideover for open or closed and
 * for the origin, in the URL, and a footer with paging. A row opens the Origin Kind's page, which
 * checks its own access: being listed opens nothing. No ranking and no totals across plans: each
 * row says how its own plan is going. Under `@3xl` each row is a block.
 */
import { computed, ref } from 'vue';
import { HuvelaRegion, HuvelaTable, type ListFilterSpec, type ListFilters, useHuvelaListState } from '../screens';
import { useTimeFormat } from '../time';
import { useSharedPlans } from './queries';
import { LIST_STATUSES, type SharedRow, planStateColor, updateStatusColor, updateStatusIcon } from './types';

const props = withDefaults(defineProps<{ origins?: readonly string[] }>(), { origins: () => [] });

const { t } = useI18n();
const format = useTimeFormat();
const filtersOpen = ref(false);
const filters = { status: { kind: 'value' }, origins: { kind: 'values', param: 'origin' } } as const satisfies ListFilterSpec;
const defaults: Partial<ListFilters<typeof filters>> = { status: 'open' };
const list = useHuvelaListState({ filters, defaults });
const rows = useSharedPlans(list, () => props.origins);

const columns = computed(() => [
  { accessorKey: 'title', header: t('huvela.action_plans.fields.title') },
  { accessorKey: 'owner', header: t('huvela.action_plans.fields.owner') },
  { accessorKey: 'dueOn', header: t('huvela.action_plans.fields.due_on') },
  { accessorKey: 'progress', header: t('huvela.action_plans.fields.progress') },
  { accessorKey: 'state', header: t('huvela.action_plans.fields.state') },
]);

const statusItems = computed(() => LIST_STATUSES.map(value => ({ value, label: t(`huvela.action_plans.list.status.${value}`) })));
const originItems = computed(() => {
  const seen = new Map<string, string>();
  for (const row of rows.data?.items ?? []) seen.set(row.origin, row.originLabelKey ? t(row.originLabelKey) : row.origin);
  return [...seen].map(([value, label]) => ({ value, label }));
});

const ownerOf = (row: SharedRow) => row.owner?.name ?? t('huvela.action_plans.unknown_person');
const dueOf = (row: SharedRow) => (row.dueOn ? format.date(row.dueOn) : '—');
const stateOf = (row: SharedRow) => (row.stateLabelKey ? t(row.stateLabelKey) : row.state);
const originOf = (row: SharedRow) => (row.originLabelKey ? t(row.originLabelKey) : row.origin);

function progressOf(row: SharedRow): string {
  if (!row.progress) return '—';
  return t('huvela.action_plans.view.progress', { done: row.progress.done, total: row.progress.open + row.progress.done });
}

const empty = computed(() => ({
  icon: 'i-lucide-list-checks',
  title: t('huvela.action_plans.list.empty_title'),
  description: t('huvela.action_plans.list.empty_description'),
}));
</script>

<template>
  <section class="flex flex-col gap-4">
    <ImansToolbar
      v-model:search="list.q.value"
      :search-placeholder="t('huvela.action_plans.list.search')"
      :filter-count="list.filterCount.value"
      @filter="filtersOpen = true"
    />
    <HuvelaRegion
      :query="rows"
      :empty="empty"
    >
      <template #default="{ data }">
        <ImansNoResults
          v-if="data.items.length === 0"
          :action-label="t('huvela.action_plans.list.clear_filters')"
          @clear-filters="list.clear()"
        />
        <HuvelaTable
          v-else
          :data="data.items"
          :caption="t('huvela.action_plans.list.title')"
        >
          <template #table>
            <UTable
              :data="[...data.items]"
              :columns="columns"
              :caption="t('huvela.action_plans.list.title')"
            >
              <template #title-cell="{ row }">
                <div class="flex flex-col">
                  <ULink
                    :to="row.original.href"
                    class="font-medium text-highlighted"
                  >
                    {{ row.original.title }}
                  </ULink>
                  <span class="text-sm text-muted">{{ originOf(row.original) }}</span>
                </div>
              </template>
              <template #owner-cell="{ row }">
                {{ ownerOf(row.original) }}
              </template>
              <template #dueOn-cell="{ row }">
                <div class="flex flex-col items-start gap-1">
                  <span>{{ dueOf(row.original) }}</span>
                  <UBadge
                    v-if="row.original.overdue"
                    :label="t('huvela.action_plans.badges.overdue')"
                    color="error"
                    variant="subtle"
                    icon="i-lucide-clock-alert"
                  />
                </div>
              </template>
              <template #progress-cell="{ row }">
                <div class="flex flex-col items-start gap-1">
                  <span>{{ progressOf(row.original) }}</span>
                  <UBadge
                    v-if="row.original.latestStatus"
                    :label="t(`huvela.action_plans.statuses.${row.original.latestStatus}`)"
                    :color="updateStatusColor(row.original.latestStatus)"
                    :icon="updateStatusIcon(row.original.latestStatus)"
                    variant="subtle"
                  />
                </div>
              </template>
              <template #state-cell="{ row }">
                <UBadge
                  :label="stateOf(row.original)"
                  :color="row.original.kind === 'plan' ? planStateColor(row.original.state) : 'neutral'"
                  variant="subtle"
                />
              </template>
            </UTable>
          </template>
          <template #card="{ row }">
            <ULink
              :to="row.href"
              class="flex min-h-16 flex-col gap-1 rounded-md py-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <span class="font-medium text-highlighted">{{ row.title }}</span>
              <span class="text-sm text-muted">{{ originOf(row) }} · {{ ownerOf(row) }}</span>
              <span class="text-sm text-muted">{{ t('huvela.action_plans.fields.due_on') }}: {{ dueOf(row) }} · {{ progressOf(row) }}</span>
              <span class="flex flex-wrap gap-2 pt-1">
                <UBadge
                  :label="stateOf(row)"
                  :color="row.kind === 'plan' ? planStateColor(row.state) : 'neutral'"
                  variant="subtle"
                />
                <UBadge
                  v-if="row.overdue"
                  :label="t('huvela.action_plans.badges.overdue')"
                  color="error"
                  variant="subtle"
                  icon="i-lucide-clock-alert"
                />
              </span>
            </ULink>
          </template>
        </HuvelaTable>
        <ImansListFooter
          v-if="data.total > 0"
          v-model:page="list.page.value"
          v-model:page-size="list.pageSize.value"
          :total="data.total"
          :page-size-options="[...list.pageSizes]"
        />
      </template>
    </HuvelaRegion>
    <ImansFilterSlideover
      v-model:filters="list.filters.value"
      v-model:open="filtersOpen"
      :empty-filters="list.defaults"
      :title="t('huvela.action_plans.list.filters_title')"
    >
      <template #default="{ draft }">
        <UFormField :label="t('huvela.action_plans.list.status_label')">
          <URadioGroup
            :model-value="LIST_STATUSES.find(status => status === draft.status)"
            :items="statusItems"
            @update:model-value="draft.status = $event ?? null"
          />
        </UFormField>
        <UFormField
          v-if="origins.length === 0"
          :label="t('huvela.action_plans.fields.origin')"
        >
          <ImansMultiSelect
            v-model="draft.origins"
            :items="originItems"
          />
        </UFormField>
      </template>
    </ImansFilterSlideover>
  </section>
</template>
