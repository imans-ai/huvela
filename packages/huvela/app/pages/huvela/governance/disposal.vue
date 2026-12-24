<script setup lang="ts">
/**
 * Governance → Disposal (ADR 0011): the batches the system proposed of records whose retention
 * ended and that no Legal Hold covers, each record with its due date and whether the legal minimum
 * it relies on awaits validation; approving a batch (with a reason) has it executed, holds and due
 * dates checked again record by record. Asking for a proposal now is also possible. The list
 * grammar: search by the Persons and Legal Entities of a batch's records, filters for state (not
 * executed by default) and the day proposed in a slideover, all in the URL. A row opens the batch
 * and its records in a detail slideover; its menu also approves it, through a slideover that counts
 * the records and asks the reason.
 */
import { DISPOSAL_BATCH_STATES, DISPOSAL_DEFAULTS, DISPOSAL_FILTERS, type DisposalBatchRow, ReasonForm, codeItems, useDisposalBatches, useRegistry } from '../../../areas/governance';
import { HuvelaRegion, HuvelaTable, useHuvelaCommand, useHuvelaListState } from '../../../kernel/screens';
import { useTimeFormat } from '../../../kernel/time';

definePageMeta({
  layout: 'shell',
  section: 'governance',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.governance', to: '/huvela/governance' }, { labelKey: 'huvela.governance.nav.disposal' }],
  permission: 'huvela.privacy.view',
});

const { t } = useI18n();
const format = useTimeFormat();
const toast = useToast();
const session = useImansSession();
const canApprove = computed(() => session.can('huvela.disposal.approve'));
const canPropose = computed(() => session.can('huvela.privacy.manage'));
const list = useHuvelaListState({ filters: DISPOSAL_FILTERS, defaults: DISPOSAL_DEFAULTS });
const batches = useDisposalBatches(list);
const registry = useRegistry();
const filtersOpen = ref(false);
const approveOpen = ref(false);
const target = ref<DisposalBatchRow | null>(null);
const detail = ref<DisposalBatchRow | null>(null);
const detailOpen = ref(false);
const today = new Date();
const approving = useHuvelaCommand<{ reason: string | null }, DisposalBatchRow>('POST', () => `/api/huvela/ui/governance/disposal/${target.value?.id ?? ''}/approve`);
const proposing = useHuvelaCommand<Record<string, never>, DisposalBatchRow | null>('POST', '/api/huvela/ui/governance/disposal/propose');

const stateItems = computed(() => codeItems(DISPOSAL_BATCH_STATES, code => t(`huvela.privacy.disposal_batch_states.${code}`)));
const activityLabel = (code: string) => {
  const found = (registry.data?.activities ?? []).find(activity => activity.activity === code);
  return found ? t(found.purposeKey) : code;
};
const titleOf = (batch: DisposalBatchRow) => t('huvela.governance.disposal.batch_title', { date: format.instant(batch.proposedAt) });
const byOf = (batch: DisposalBatchRow) => (batch.proposedBy === null
  ? t('huvela.governance.disposal.by_sweep')
  : t('huvela.governance.disposal.by_person', { name: batch.proposedByName ?? '—' }));

const columns = computed(() => [
  { accessorKey: 'proposedAt', header: t('huvela.governance.disposal.columns.proposed') },
  { id: 'records', header: t('huvela.governance.disposal.columns.records') },
  { accessorKey: 'state', header: t('huvela.governance.fields.state') },
  { id: 'actions', header: '' },
]);

function open(batch: DisposalBatchRow): void {
  detail.value = batch;
  detailOpen.value = true;
}

function rowActions(batch: DisposalBatchRow) {
  const main = [{ label: t('huvela.governance.list.details'), icon: 'i-lucide-panel-right-open', onSelect: () => open(batch) }];
  if (!canApprove.value || batch.state !== 'proposed') return [main];
  return [main, [{ label: t('huvela.governance.disposal.approve.action'), icon: 'i-lucide-trash-2', color: 'error' as const, onSelect: () => startApproval(batch) }]];
}

function startApproval(batch: DisposalBatchRow) {
  target.value = batch;
  approveOpen.value = true;
}

function approveDetail(): void {
  if (detail.value) startApproval(detail.value);
}

async function approve(reason: string): Promise<string | null> {
  const batch = target.value;
  if (!batch) return null;
  const done = await approving.run({ reason: reason || null }, { expectedVersion: batch.version });
  if (!done) return approving.message ?? '';
  toast.add({ title: t('huvela.governance.disposal.approve.done'), color: 'success', icon: 'i-lucide-check' });
  detailOpen.value = false;
  await batches.refresh();
  return null;
}

async function propose() {
  const done = await proposing.run({});
  if (done === undefined) {
    toast.add({ title: proposing.message, color: 'error', icon: 'i-lucide-circle-alert' });
    return;
  }
  toast.add({ title: done ? t('huvela.governance.disposal.proposed') : t('huvela.governance.disposal.nothing_due'), color: done ? 'success' : 'info', icon: 'i-lucide-check' });
  await batches.refresh();
}

const empty = computed(() => ({
  icon: 'i-lucide-trash-2',
  title: t('huvela.governance.disposal.empty.title'),
  description: t('huvela.governance.disposal.empty.description'),
}));
</script>

<template>
  <ImansPage
    id="huvela-governance-disposal"
    width="full"
  >
    <template #intro>
      <ImansPageIntro
        icon="i-lucide-trash-2"
        :title="t('huvela.governance.nav.disposal')"
        :description="t('huvela.governance.disposal.intro')"
      />
    </template>
    <template #toolbar>
      <ImansToolbar
        v-model:search="list.q.value"
        :search-placeholder="t('huvela.governance.disposal.search')"
        :filter-count="list.filterCount.value"
        @filter="filtersOpen = true"
      >
        <template
          v-if="canPropose"
          #actions
        >
          <UButton
            :label="t('huvela.governance.disposal.propose')"
            icon="i-lucide-list-checks"
            color="primary"
            :loading="proposing.pending"
            @click="propose()"
          />
        </template>
      </ImansToolbar>
    </template>
    <HuvelaRegion
      :query="batches"
      :empty="empty"
    >
      <template #default="{ data }">
        <ImansNoResults
          v-if="data.items.length === 0"
          :action-label="t('huvela.governance.list.clear_filters')"
          @clear-filters="list.clear()"
        />
        <HuvelaTable
          v-else
          :data="data.items"
          :caption="t('huvela.governance.nav.disposal')"
        >
          <template #table>
            <UTable
              :data="[...data.items]"
              :columns="columns"
              :caption="t('huvela.governance.nav.disposal')"
              :on-select="(_event: Event, row: { original: DisposalBatchRow }) => open(row.original)"
            >
              <template #proposedAt-cell="{ row }">
                <button
                  type="button"
                  class="flex flex-col rounded-md text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  :aria-label="t('huvela.governance.disposal.open_named', { title: titleOf(row.original) })"
                  @click.stop="open(row.original)"
                >
                  <span class="font-medium text-highlighted">{{ titleOf(row.original) }}</span>
                  <span class="text-sm text-muted">{{ byOf(row.original) }}</span>
                </button>
              </template>
              <template #records-cell="{ row }">
                <div class="flex flex-col">
                  <span class="tabular-nums">{{ t('huvela.governance.disposal.record_count', row.original.items.length) }}</span>
                  <span
                    v-if="row.original.awaitingValidation"
                    class="flex items-center gap-1 text-sm text-warning"
                  >
                    <UIcon
                      name="i-lucide-triangle-alert"
                      class="size-4"
                    />
                    {{ t('huvela.governance.disposal.awaiting_short') }}
                  </span>
                </div>
              </template>
              <template #state-cell="{ row }">
                <UBadge
                  :label="t(`huvela.privacy.disposal_batch_states.${row.original.state}`)"
                  :color="row.original.state === 'proposed' ? 'warning' : 'neutral'"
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
                      :label="t('huvela.governance.disposal.menu', { title: titleOf(row.original) })"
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
                :aria-label="t('huvela.governance.disposal.open_named', { title: titleOf(row) })"
                @click="open(row)"
              >
                <span class="font-medium text-highlighted">{{ titleOf(row) }}</span>
                <span class="text-sm">{{ t('huvela.governance.disposal.record_count', row.items.length) }}</span>
                <span class="text-sm text-muted">{{ t(`huvela.privacy.disposal_batch_states.${row.state}`) }} · {{ byOf(row) }}</span>
              </button>
              <UDropdownMenu
                :items="rowActions(row)"
                :content="{ align: 'end' }"
              >
                <ImansIconButton
                  icon="i-lucide-ellipsis-vertical"
                  :label="t('huvela.governance.disposal.menu', { title: titleOf(row) })"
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
        v-if="batches.data && batches.data.total > 0"
        v-model:page="list.page.value"
        v-model:page-size="list.pageSize.value"
        :total="batches.data.total"
        :page-size-options="[...list.pageSizes]"
      />
    </template>
    <ImansFilterSlideover
      v-model:filters="list.filters.value"
      v-model:open="filtersOpen"
      :empty-filters="list.defaults"
      :title="t('huvela.governance.list.filters_title')"
    >
      <template #default="{ draft }">
        <UFormField :label="t('huvela.governance.fields.state')">
          <ImansMultiSelect
            v-model="draft.state"
            :items="stateItems"
          />
        </UFormField>
        <UFormField :label="t('huvela.governance.disposal.columns.proposed')">
          <ImansDateRangePicker
            v-model="draft.period"
            clearable
            :max-date="today"
          />
        </UFormField>
      </template>
    </ImansFilterSlideover>
    <USlideover
      v-model:open="detailOpen"
      :title="detail ? titleOf(detail) : ''"
      :description="detail ? byOf(detail) : undefined"
    >
      <template #body>
        <div
          v-if="detail"
          class="flex flex-col gap-4"
        >
          <UAlert
            v-if="detail.awaitingValidation"
            color="warning"
            variant="subtle"
            icon="i-lucide-triangle-alert"
            :title="t('huvela.governance.disposal.awaiting_validation')"
          />
          <p
            v-if="detail.approvedAt"
            class="text-sm text-muted"
          >
            {{ t('huvela.governance.disposal.approved_by', { at: format.instant(detail.approvedAt), name: detail.approvedByName ?? '—', reason: detail.approvalReason ?? '—' }) }}
          </p>
          <ul
            role="list"
            class="flex flex-col divide-y divide-default"
          >
            <li
              v-for="item in detail.items"
              :key="item.id"
              class="flex flex-col gap-1 py-3"
            >
              <span class="font-medium text-highlighted">{{ item.personName ?? t('huvela.governance.unknown_person') }}</span>
              <span class="text-sm">{{ activityLabel(item.activity) }} · {{ item.legalEntityName ?? '—' }}</span>
              <span class="text-sm text-muted">{{ t('huvela.governance.disposal.due_since', { date: format.date(item.dueOn) }) }}</span>
              <UBadge
                class="self-start"
                :label="t(`huvela.privacy.disposal_outcomes.${item.outcome}`)"
                :color="item.outcome === 'disposed' ? 'success' : 'neutral'"
                variant="outline"
              />
            </li>
          </ul>
        </div>
      </template>
      <template
        v-if="detail && canApprove && detail.state === 'proposed'"
        #footer
      >
        <UButton
          :label="t('huvela.governance.disposal.approve.action')"
          color="primary"
          @click="approveDetail()"
        />
      </template>
    </USlideover>
    <ReasonForm
      v-model:open="approveOpen"
      :title="t('huvela.governance.disposal.approve.title')"
      :intro="t('huvela.governance.disposal.approve.intro', { count: target?.items.length ?? 0 })"
      :submit-label="t('huvela.governance.disposal.approve.submit')"
      :action="approve"
    />
  </ImansPage>
</template>
