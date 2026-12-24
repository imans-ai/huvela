<script setup lang="ts">
/**
 * Settings → Substitutes (ADR 0007): who stands in for whom, from when to when and for which
 * Request Types. An approver names their own; a manager of approvals sees and names everyone's. A
 * Substitute only decides approvals, inside the period, and is ended rather than changed. The list
 * grammar: search by either name or the reason, filters for state (scheduled or in force by
 * default), Request Type and a period the Substitute overlaps, all in the URL. A row opens the
 * Substitute in a detail slideover; its menu ends it, confirmed with the Substitute's name.
 */
import { SUBSTITUTE_DEFAULTS, SUBSTITUTE_FILTERS, SUBSTITUTE_STATES, SubstituteForm, type SubstituteRow, useRoutes, useSubstitutes } from '../../../../kernel/approvals';
import { HuvelaRegion, HuvelaTable, useHuvelaCommand, useHuvelaListState } from '../../../../kernel/screens';
import { useTimeFormat } from '../../../../kernel/time';

definePageMeta({
  layout: 'shell',
  section: 'settings',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.settings', to: '/huvela/settings' }, { labelKey: 'huvela.approvals.nav.substitutes' }],
  permission: 'huvela.approvals.decide',
});

const { t } = useI18n();
const format = useTimeFormat();
const session = useImansSession();
const confirm = useImansConfirm();
const toast = useToast();
const canManage = computed(() => session.can('huvela.approvals.manage'));
const list = useHuvelaListState({ filters: SUBSTITUTE_FILTERS, defaults: SUBSTITUTE_DEFAULTS });
const substitutes = useSubstitutes(list);
const routes = useRoutes();
const formOpen = ref(false);
const filtersOpen = ref(false);
const detail = ref<SubstituteRow | null>(null);
const detailOpen = ref(false);
const target = ref('');
const ending = useHuvelaCommand<Record<string, never>, SubstituteRow>('POST', () => `/api/huvela/ui/approvals/substitutes/${target.value}/end`);
const STATE_COLORS = { scheduled: 'info', in_force: 'success', past: 'neutral', ended: 'neutral' } as const;
const stateItems = computed(() => SUBSTITUTE_STATES.map(value => ({ value, label: t(`huvela.approvals.substitutes.states.${value}`) })));
const typeItems = computed(() => (routes.data ?? []).map(type => ({ value: type.key, label: t(type.labelKey) })));

const columns = computed(() => [
  { accessorKey: 'substitute', header: t('huvela.approvals.substitutes.fields.substitute') },
  { accessorKey: 'approver', header: t('huvela.approvals.substitutes.fields.approver') },
  { accessorKey: 'period', header: t('huvela.approvals.substitutes.fields.period') },
  { accessorKey: 'types', header: t('huvela.approvals.substitutes.fields.request_types') },
  { accessorKey: 'state', header: t('huvela.approvals.substitutes.fields.state') },
  { id: 'actions', header: '' },
]);

const typeLabel = (key: string) => {
  const found = (routes.data ?? []).find(type => type.key === key);
  return found ? t(found.labelKey) : key;
};
const typesOf = (row: SubstituteRow) => (row.requestTypes ? row.requestTypes.map(typeLabel).join(', ') : t('huvela.approvals.substitutes.every_type'));
const nameOf = (row: SubstituteRow) => row.substituteName ?? '—';
const periodOf = (row: SubstituteRow) => `${format.date(row.from)} → ${format.date(row.to)}`;
const endable = (row: SubstituteRow) => row.state === 'scheduled' || row.state === 'in_force';

function open(row: SubstituteRow): void {
  detail.value = row;
  detailOpen.value = true;
}

function rowActions(row: SubstituteRow) {
  const main = [{ label: t('huvela.approvals.substitutes.details'), icon: 'i-lucide-panel-right-open', onSelect: () => open(row) }];
  if (!endable(row)) return [main];
  return [main, [{ label: t('huvela.approvals.substitutes.end.action'), icon: 'i-lucide-user-round-x', color: 'error' as const, onSelect: () => end(row) }]];
}

async function end(row: SubstituteRow) {
  const name = row.substituteName ?? '';
  const confirmed = await confirm({
    title: t('huvela.approvals.substitutes.end.title', { name }),
    description: t('huvela.approvals.substitutes.end.description'),
    confirmLabel: t('huvela.approvals.substitutes.end.confirm'),
    destructive: true,
  });
  if (!confirmed) return;
  target.value = row.id;
  const done = await ending.run({}, { expectedVersion: row.version });
  if (!done) {
    toast.add({ title: ending.message, color: 'error', icon: 'i-lucide-circle-alert' });
    return;
  }
  toast.add({ title: t('huvela.approvals.substitutes.end.done', { name }), color: 'success', icon: 'i-lucide-check' });
  detailOpen.value = false;
  await substitutes.refresh();
}

function endDetail(): void {
  if (detail.value) void end(detail.value);
}

const empty = computed(() => ({
  icon: 'i-lucide-user-round-check',
  title: t('huvela.approvals.substitutes.empty.title'),
  description: t('huvela.approvals.substitutes.empty.description'),
}));
</script>

<template>
  <ImansPage
    id="huvela-approval-substitutes"
    width="full"
  >
    <template #toolbar>
      <ImansToolbar
        v-model:search="list.q.value"
        :search-placeholder="t('huvela.approvals.substitutes.search')"
        :filter-count="list.filterCount.value"
        @filter="filtersOpen = true"
      >
        <template #actions>
          <UButton
            :label="t('huvela.approvals.substitutes.new')"
            icon="i-lucide-plus"
            color="primary"
            @click="formOpen = true"
          />
        </template>
      </ImansToolbar>
    </template>
    <HuvelaRegion
      :query="substitutes"
      :empty="empty"
    >
      <template #default="{ data }">
        <ImansNoResults
          v-if="data.items.length === 0"
          :action-label="t('huvela.approvals.substitutes.clear_filters')"
          @clear-filters="list.clear()"
        />
        <HuvelaTable
          v-else
          :data="data.items"
          :caption="t('huvela.approvals.nav.substitutes')"
        >
          <template #table>
            <UTable
              :data="[...data.items]"
              :columns="columns"
              :caption="t('huvela.approvals.nav.substitutes')"
              :on-select="(_event: Event, row: { original: SubstituteRow }) => open(row.original)"
            >
              <template #substitute-cell="{ row }">
                <div class="flex flex-col">
                  <button
                    type="button"
                    class="self-start rounded-md text-start font-medium text-highlighted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                    :aria-label="t('huvela.approvals.substitutes.open_named', { name: nameOf(row.original) })"
                    @click.stop="open(row.original)"
                  >
                    {{ nameOf(row.original) }}
                  </button>
                  <span
                    v-if="row.original.reason"
                    class="text-sm text-muted"
                  >{{ row.original.reason }}</span>
                </div>
              </template>
              <template #approver-cell="{ row }">
                {{ row.original.approverName ?? '—' }}
              </template>
              <template #period-cell="{ row }">
                {{ periodOf(row.original) }}
              </template>
              <template #types-cell="{ row }">
                {{ typesOf(row.original) }}
              </template>
              <template #state-cell="{ row }">
                <UBadge
                  :label="t(`huvela.approvals.substitutes.states.${row.original.state}`)"
                  :color="STATE_COLORS[row.original.state]"
                  variant="subtle"
                />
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
                      :label="t('huvela.approvals.substitutes.menu', { name: nameOf(row.original) })"
                      variant="ghost"
                    />
                  </UDropdownMenu>
                </div>
              </template>
            </UTable>
          </template>
          <template #card="{ row }">
            <div class="flex items-start justify-between gap-2">
              <button
                type="button"
                class="flex min-h-16 min-w-0 flex-col gap-1 rounded-md text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                :aria-label="t('huvela.approvals.substitutes.open_named', { name: nameOf(row) })"
                @click="open(row)"
              >
                <span class="font-medium text-highlighted">{{ nameOf(row) }}</span>
                <span class="text-sm">{{ t('huvela.approvals.substitutes.fields.approver') }}: {{ row.approverName ?? '—' }}</span>
                <span class="text-sm text-muted">{{ periodOf(row) }} · {{ t(`huvela.approvals.substitutes.states.${row.state}`) }}</span>
              </button>
              <UDropdownMenu
                :items="rowActions(row)"
                :content="{ align: 'end' }"
              >
                <ImansIconButton
                  icon="i-lucide-ellipsis-vertical"
                  :label="t('huvela.approvals.substitutes.menu', { name: nameOf(row) })"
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
        v-if="substitutes.data && substitutes.data.total > 0"
        v-model:page="list.page.value"
        v-model:page-size="list.pageSize.value"
        :total="substitutes.data.total"
        :page-size-options="[...list.pageSizes]"
      />
    </template>
    <ImansFilterSlideover
      v-model:filters="list.filters.value"
      v-model:open="filtersOpen"
      :empty-filters="list.defaults"
      :title="t('huvela.approvals.substitutes.filters_title')"
    >
      <template #default="{ draft }">
        <UFormField :label="t('huvela.approvals.substitutes.fields.state')">
          <ImansMultiSelect
            v-model="draft.state"
            :items="stateItems"
          />
        </UFormField>
        <UFormField :label="t('huvela.approvals.substitutes.fields.request_types')">
          <ImansMultiSelect
            v-model="draft.requestType"
            :items="typeItems"
            :loading="routes.status === 'loading'"
          />
        </UFormField>
        <UFormField :label="t('huvela.approvals.substitutes.fields.period')">
          <ImansDateRangePicker
            v-model="draft.period"
            clearable
          />
        </UFormField>
      </template>
    </ImansFilterSlideover>
    <USlideover
      v-model:open="detailOpen"
      :title="detail ? nameOf(detail) : ''"
      :description="detail ? t(`huvela.approvals.substitutes.states.${detail.state}`) : undefined"
    >
      <template #body>
        <dl
          v-if="detail"
          class="flex flex-col gap-4"
        >
          <div>
            <dt class="text-sm text-muted">
              {{ t('huvela.approvals.substitutes.fields.approver') }}
            </dt>
            <dd>{{ detail.approverName ?? '—' }}</dd>
          </div>
          <div>
            <dt class="text-sm text-muted">
              {{ t('huvela.approvals.substitutes.fields.period') }}
            </dt>
            <dd>{{ periodOf(detail) }}</dd>
          </div>
          <div>
            <dt class="text-sm text-muted">
              {{ t('huvela.approvals.substitutes.fields.request_types') }}
            </dt>
            <dd>{{ typesOf(detail) }}</dd>
          </div>
          <div>
            <dt class="text-sm text-muted">
              {{ t('huvela.approvals.substitutes.fields.reason') }}
            </dt>
            <dd class="break-words">
              {{ detail.reason ?? '—' }}
            </dd>
          </div>
        </dl>
      </template>
      <template
        v-if="detail && endable(detail)"
        #footer
      >
        <UButton
          :label="t('huvela.approvals.substitutes.end.action')"
          color="neutral"
          variant="outline"
          :loading="ending.pending"
          @click="endDetail()"
        />
      </template>
    </USlideover>
    <SubstituteForm
      v-model:open="formOpen"
      :request-types="routes.data ?? []"
      :for-others="canManage"
      @saved="substitutes.refresh()"
    />
  </ImansPage>
</template>
