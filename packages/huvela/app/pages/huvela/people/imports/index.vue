<script setup lang="ts">
/**
 * Import Runs (`/huvela/people/imports`; ADR 0018): every run with its state, counts and when its
 * file is disposed, the templates of the sheets this Organization may import, and a new run. The
 * list grammar: search by file name, filters for state, mode, sheet and the day started in a
 * slideover, all in the URL; the state is the App Shell's job badge. A row opens the run's page,
 * where it is mapped, validated, committed or reverted after its preview, so the row menu only
 * opens it.
 */
import {
  RUN_FILTERS, RUN_MODES, RUN_STATES, type RunSummary, StartRunForm, failureText, jobStatusOf, useImportRuns, useImportSheets, useTemplateDownload,
} from '../../../../kernel/import';
import { HuvelaRegion, HuvelaTable, useHuvelaListState } from '../../../../kernel/screens';
import { useTimeFormat } from '../../../../kernel/time';

definePageMeta({
  layout: 'shell',
  section: 'people',
  breadcrumb: [{ labelKey: 'huvela.import.nav.imports' }],
  permission: 'huvela.import.prepare',
});

const { t } = useI18n();
const format = useTimeFormat();
const list = useHuvelaListState({ filters: RUN_FILTERS });
const runs = useImportRuns(list);
const sheets = useImportSheets();
const download = useTemplateDownload();
const formOpen = ref(false);
const filtersOpen = ref(false);
const today = new Date();

const templateItems = computed(() => (sheets.data ?? []).map(sheet => ({
  label: t(sheet.labelKey),
  icon: 'i-lucide-file-spreadsheet',
  onSelect: () => download(sheet),
})));
const stateItems = computed(() => RUN_STATES.map(value => ({ value, label: t(`huvela.import.states.${value}`) })));
const modeItems = computed(() => RUN_MODES.map(value => ({ value, label: t(`huvela.import.modes.${value}`) })));
const sheetItems = computed(() => (sheets.data ?? []).map(sheet => ({ value: sheet.code, label: t(sheet.labelKey) })));

const columns = computed(() => [
  { accessorKey: 'createdAt', header: t('huvela.import.list.started') },
  { accessorKey: 'fileNames', header: t('huvela.import.list.files') },
  { accessorKey: 'state', header: t('huvela.import.list.state') },
  { accessorKey: 'counts', header: t('huvela.import.list.rows') },
  { accessorKey: 'disposal', header: t('huvela.import.list.disposal') },
  { id: 'actions', header: '' },
]);

function counts(run: RunSummary): string {
  return [
    t('huvela.import.list.count_rows', { count: run.counts.rows }),
    t('huvela.import.list.count_create', { count: run.counts.create }),
    t('huvela.import.list.count_update', { count: run.counts.update }),
    t('huvela.import.list.count_errors', { count: run.counts.errors }),
  ].join(' · ');
}

function disposal(run: RunSummary): string {
  if (run.disposal.disposedAt) return t('huvela.import.list.disposed_on', { date: format.instant(run.disposal.disposedAt) });
  if (run.disposal.overdue) return t('huvela.import.list.disposal_overdue');
  return t('huvela.import.list.disposal_due', { date: format.instant(run.disposal.due) });
}

const pathOf = (run: RunSummary) => `/huvela/people/imports/${run.id}`;
const nameOf = (run: RunSummary) => t('huvela.import.list.open_named', { date: format.instant(run.createdAt) });

function open(run: RunSummary): void {
  void navigateTo(pathOf(run));
}

function rowActions(run: RunSummary) {
  return [[{ label: t('huvela.import.list.open'), icon: 'i-lucide-arrow-right', to: pathOf(run) }]];
}

const empty = computed(() => ({
  icon: 'i-lucide-file-up',
  title: t('huvela.import.list.empty.title'),
  description: t('huvela.import.list.empty.description'),
}));
</script>

<template>
  <ImansPage
    id="huvela-people-imports"
    width="full"
  >
    <template #intro>
      <ImansPageIntro
        icon="i-lucide-file-up"
        :title="t('huvela.import.nav.imports')"
        :description="t('huvela.import.list.intro')"
      />
    </template>
    <template #toolbar>
      <ImansToolbar
        v-model:search="list.q.value"
        :search-placeholder="t('huvela.import.list.search')"
        :filter-count="list.filterCount.value"
        @filter="filtersOpen = true"
      >
        <template #actions>
          <UDropdownMenu
            v-if="templateItems.length > 0"
            :items="templateItems"
          >
            <UButton
              :label="t('huvela.import.list.templates')"
              icon="i-lucide-download"
              color="neutral"
              variant="outline"
            />
          </UDropdownMenu>
          <UButton
            :label="t('huvela.import.list.new')"
            icon="i-lucide-plus"
            color="primary"
            @click="formOpen = true"
          />
        </template>
      </ImansToolbar>
    </template>
    <HuvelaRegion
      :query="runs"
      :empty="empty"
    >
      <template #default="{ data }">
        <ImansNoResults
          v-if="data.items.length === 0"
          :action-label="t('huvela.import.list.clear_filters')"
          @clear-filters="list.clear()"
        />
        <HuvelaTable
          v-else
          :data="data.items"
          :caption="t('huvela.import.nav.imports')"
        >
          <template #table>
            <UTable
              :data="[...data.items]"
              :columns="columns"
              :caption="t('huvela.import.nav.imports')"
              :ui="{ td: 'whitespace-normal' }"
              :on-select="(_event: Event, row: { original: RunSummary }) => open(row.original)"
            >
              <template #createdAt-cell="{ row }">
                <NuxtLink
                  :to="pathOf(row.original)"
                  class="rounded-md font-medium text-highlighted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  :aria-label="nameOf(row.original)"
                  @click.stop
                >
                  {{ format.instant(row.original.createdAt) }}
                </NuxtLink>
                <span class="block text-sm text-muted">
                  {{ t(`huvela.import.modes.${row.original.mode}`) }} · {{ t('huvela.import.list.cutover', { date: format.date(row.original.cutoverDate) }) }}
                </span>
              </template>
              <template #fileNames-cell="{ row }">
                {{ row.original.fileNames.join(', ') }}
              </template>
              <template #state-cell="{ row }">
                <ImansJobStatusBadge
                  :status="jobStatusOf(row.original.state)"
                  :label="t(`huvela.import.states.${row.original.state}`)"
                />
                <span
                  v-if="row.original.failure"
                  class="mt-1 block max-w-64 text-sm text-error"
                >
                  {{ failureText(row.original.failure, t) }}
                </span>
              </template>
              <template #counts-cell="{ row }">
                {{ counts(row.original) }}
              </template>
              <template #disposal-cell="{ row }">
                <span :class="{ 'text-warning': row.original.disposal.overdue }">
                  {{ disposal(row.original) }}
                </span>
              </template>
              <template #actions-cell="{ row }">
                <div
                  class="flex justify-end"
                  @click.stop
                >
                  <UDropdownMenu
                    :items="rowActions(row.original)"
                    :content="{ align: 'end' }"
                  >
                    <ImansIconButton
                      icon="i-lucide-ellipsis-vertical"
                      :label="t('huvela.import.list.menu', { date: format.instant(row.original.createdAt) })"
                      variant="ghost"
                    />
                  </UDropdownMenu>
                </div>
              </template>
            </UTable>
          </template>
          <template #card="{ row }">
            <div class="flex items-start justify-between gap-2">
              <NuxtLink
                :to="pathOf(row)"
                class="flex min-h-16 min-w-0 flex-col gap-1 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                :aria-label="nameOf(row)"
              >
                <span class="font-medium text-highlighted">{{ format.instant(row.createdAt) }}</span>
                <span class="break-words text-sm">{{ row.fileNames.join(', ') }}</span>
                <span class="text-sm text-muted">{{ counts(row) }}</span>
                <span>
                  <ImansJobStatusBadge
                    :status="jobStatusOf(row.state)"
                    :label="t(`huvela.import.states.${row.state}`)"
                  />
                </span>
                <span
                  v-if="row.failure"
                  class="text-sm text-error"
                >{{ failureText(row.failure, t) }}</span>
              </NuxtLink>
              <UDropdownMenu
                :items="rowActions(row)"
                :content="{ align: 'end' }"
              >
                <ImansIconButton
                  icon="i-lucide-ellipsis-vertical"
                  :label="t('huvela.import.list.menu', { date: format.instant(row.createdAt) })"
                  variant="ghost"
                />
              </UDropdownMenu>
            </div>
          </template>
        </HuvelaTable>
      </template>
    </HuvelaRegion>
    <template #footer>
      <ImansListFooter
        v-if="runs.data && runs.data.total > 0"
        v-model:page="list.page.value"
        v-model:page-size="list.pageSize.value"
        :total="runs.data.total"
        :page-size-options="[...list.pageSizes]"
      />
    </template>
    <ImansFilterSlideover
      v-model:filters="list.filters.value"
      v-model:open="filtersOpen"
      :empty-filters="list.defaults"
      :title="t('huvela.import.list.filters_title')"
    >
      <template #default="{ draft }">
        <UFormField :label="t('huvela.import.list.state')">
          <ImansMultiSelect
            v-model="draft.state"
            :items="stateItems"
          />
        </UFormField>
        <UFormField :label="t('huvela.import.list.mode')">
          <ImansMultiSelect
            v-model="draft.mode"
            :items="modeItems"
          />
        </UFormField>
        <UFormField :label="t('huvela.import.list.sheet')">
          <ImansMultiSelect
            v-model="draft.sheet"
            :items="sheetItems"
            :loading="sheets.status === 'loading'"
          />
        </UFormField>
        <UFormField :label="t('huvela.import.list.started')">
          <ImansDateRangePicker
            v-model="draft.period"
            clearable
            :max-date="today"
          />
        </UFormField>
      </template>
    </ImansFilterSlideover>
    <StartRunForm
      v-model:open="formOpen"
      @started="run => navigateTo(`/huvela/people/imports/${run.id}`)"
    />
  </ImansPage>
</template>
