<script setup lang="ts">
/**
 * One Collective Adjustment (`/huvela/pay/adjustments/[id]`; ADR 0170). It answers "what changes
 * for whom if this applies, and where does it stand":
 *
 * - the lifecycle (planned, previewed, decided by HR and a payroll approver, applied) as a stage
 *   track, with the next step as the page's action (preview, submit, withdraw);
 * - a proportion bar of the rows by state whose segments filter the table below (its legend is the
 *   keyboard twin), and the table of rows: before and after on the data-base, the later intervals a
 *   retroactive clause rebuilds, closed periods touched, warnings; a row opens its explanation with
 *   the before-and-after pane and, while nobody decides the adjustment, the revision form.
 *
 * "No" list: no ranking of people, no totals of pay, nothing applied by a click on a row; a row the
 * viewer may not read with its amounts shows that it is hidden.
 *
 * Phone: the stage track turns vertical, the table becomes one block per row with the before and
 * after amounts and the row's state; the slideovers take the full width.
 */
import {
  type AdjustmentRow, ROW_STATES, ReviseRowForm, WithdrawAdjustmentForm, lifecycleStages, reasonKey, rowColor, rowsIn, stateColor, useAdjustmentStep,
  useCollectiveAdjustment,
} from '../../../../areas/pay';
import { HuvelaRegion, HuvelaTable } from '../../../../kernel/screens';
import { useTimeFormat } from '../../../../kernel/time';
import { SegmentedBar, StageTrack, useStageTrackCopy } from '../../../../kernel/visual';

definePageMeta({
  layout: 'shell',
  section: 'administration',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.administration' }, { labelKey: 'huvela.pay.nav.pay' }, { labelKey: 'huvela.pay.nav.adjustments', to: '/huvela/pay/adjustments' }, { labelKey: 'huvela.pay.nav.adjustment' }],
  permission: 'huvela.pay.manage',
});

const { t, locale } = useI18n();
const format = useTimeFormat();
const route = useRoute();
const id = computed(() => String(route.params.id));
const adjustment = useCollectiveAdjustment(id);
const preview = useAdjustmentStep(id, 'preview');
const submit = useAdjustmentStep(id, 'submit');
const filter = ref<string | null>(null);
const opened = ref<AdjustmentRow | null>(null);
const rowOpen = ref(false);
const withdrawOpen = ref(false);
const stageCopy = useStageTrackCopy(() => t('huvela.pay.adjustments.detail.lifecycle'));

const money = (amount: string | null | undefined, currency: string | null) => {
  if (amount === null || amount === undefined) return null;
  return currency ? new Intl.NumberFormat(locale.value, { style: 'currency', currency }).format(Number(amount)) : amount;
};
const hiddenText = computed(() => t('huvela.pay.adjustments.row.hidden_short'));
const before = (row: AdjustmentRow) => (row.hidden.includes('oldAmount') ? hiddenText.value : money(row.oldAmount, row.currency) ?? '—');
const after = (row: AdjustmentRow) => (row.hidden.includes('proposedAmount') ? hiddenText.value : money(row.proposedAmount, row.currency) ?? '—');

const stages = computed(() => {
  const state = adjustment.data?.state;
  if (!state) return [];
  return lifecycleStages(state).map(stage => ({
    id: stage.id,
    label: t(`huvela.pay.adjustments.detail.stages.${stage.id}`),
    state: stage.state,
  }));
});

const segments = computed(() => {
  const rows = adjustment.data?.rows ?? [];
  const tones = { resolved: 'chart-1', needs_review: 'chart-4', excluded: 'chart-6' } as const;
  const patterns = { resolved: undefined, needs_review: 'stripes', excluded: 'dots' } as const;
  return ROW_STATES.map(state => ({
    key: state,
    label: t(`huvela.pay.adjustments.row_states.${state}`),
    count: rows.filter(row => row.state === state).length,
    tone: tones[state],
    ...(patterns[state] ? { pattern: patterns[state] } : {}),
  }));
});

const shown = computed(() => rowsIn(adjustment.data?.rows ?? [], filter.value));

const columns = computed(() => [
  { accessorKey: 'displayName', header: t('huvela.pay.adjustments.detail.person') },
  { accessorKey: 'state', header: t('huvela.pay.adjustments.detail.row_state') },
  { id: 'before', header: t('huvela.pay.adjustments.row.before') },
  { id: 'after', header: t('huvela.pay.adjustments.row.after') },
  { id: 'later', header: t('huvela.pay.adjustments.detail.later') },
  { id: 'actions', header: '' },
]);

function openRow(row: AdjustmentRow) {
  opened.value = row;
  rowOpen.value = true;
}

async function step(command: typeof preview) {
  const version = adjustment.data?.version;
  if (version === undefined) return;
  if (await command.run({}, { expectedVersion: version })) await adjustment.refresh();
}

const stepMessage = computed(() => preview.message ?? submit.message ?? '');
</script>

<template>
  <ImansPage
    id="huvela-pay-adjustment"
    width="full"
  >
    <HuvelaRegion
      :query="adjustment"
      :not-found="{ title: t('huvela.pay.adjustments.detail.not_found') }"
    >
      <template #default="{ data }">
        <div class="flex flex-col gap-6">
          <ImansPageIntro
            icon="i-lucide-trending-up"
            :title="data.title"
            :description="t('huvela.pay.adjustments.detail.intro', { entity: data.legalEntityName, date: format.date(data.effectDate), previous: format.date(data.previousDataBase) })"
          />
          <div class="flex flex-wrap items-center gap-2">
            <UBadge
              :label="t(`huvela.pay.adjustments.states.${data.state}`)"
              :color="stateColor(data.state)"
              variant="subtle"
            />
            <UButton
              v-if="data.can.preview"
              :label="t('huvela.pay.adjustments.detail.preview')"
              icon="i-lucide-scan-eye"
              color="neutral"
              variant="outline"
              :loading="preview.pending"
              @click="step(preview)"
            />
            <UButton
              v-if="data.state === 'previewed'"
              :label="t('huvela.pay.adjustments.detail.submit')"
              icon="i-lucide-send"
              color="primary"
              :disabled="!data.can.submit"
              :loading="submit.pending"
              @click="step(submit)"
            />
            <UButton
              v-if="data.can.withdraw"
              :label="t('huvela.pay.adjustments.detail.withdraw')"
              icon="i-lucide-undo-2"
              color="neutral"
              variant="outline"
              @click="withdrawOpen = true"
            />
          </div>
          <ImansFormError :message="stepMessage" />
          <StageTrack
            :stages="stages"
            :copy="stageCopy"
            compact
          />
          <UAlert
            v-if="data.retroactive && data.state !== 'applied' && data.state !== 'withdrawn'"
            color="info"
            variant="subtle"
            icon="i-lucide-history"
            :title="t('huvela.pay.adjustments.detail.retroactive_title')"
            :description="t('huvela.pay.adjustments.detail.retroactive_description', { date: format.date(data.effectDate) })"
          />
          <UAlert
            v-if="data.state === 'previewed' && !data.can.submit"
            color="warning"
            variant="subtle"
            icon="i-lucide-circle-help"
            :description="t('huvela.pay.adjustments.detail.review_first', { count: data.counts.needsReview }, data.counts.needsReview)"
          />
          <UAlert
            v-if="data.state === 'draft' && data.note"
            color="warning"
            variant="subtle"
            icon="i-lucide-corner-up-left"
            :title="t('huvela.pay.adjustments.detail.returned')"
            :description="t(reasonKey(data.note))"
          />
          <p
            v-if="data.state === 'applied' && data.appliedAt"
            class="text-sm"
          >
            {{ t('huvela.pay.adjustments.detail.applied', { at: format.instant(data.appliedAt), leavers: data.counts.leavers }, data.counts.leavers) }}
          </p>
          <SegmentedBar
            v-model:active="filter"
            :label="t('huvela.pay.adjustments.detail.by_state')"
            :segments="segments"
          />
          <p
            v-if="data.hiddenRows > 0"
            class="text-sm text-muted"
          >
            {{ t('huvela.pay.adjustments.detail.hidden_rows', { count: data.hiddenRows }, data.hiddenRows) }}
          </p>
          <HuvelaTable
            :data="shown"
            :caption="t('huvela.pay.adjustments.detail.rows')"
          >
            <template #table>
              <UTable
                :data="[...shown]"
                :columns="columns"
                :caption="t('huvela.pay.adjustments.detail.rows')"
              >
                <template #displayName-cell="{ row }">
                  <span class="font-medium text-highlighted">{{ row.original.displayName }}</span>
                  <span
                    v-if="row.original.leaver"
                    class="block text-sm text-muted"
                  >{{ t('huvela.pay.adjustments.detail.leaver') }}</span>
                </template>
                <template #state-cell="{ row }">
                  <UBadge
                    :label="t(`huvela.pay.adjustments.row_states.${row.original.state}`)"
                    :color="rowColor(row.original.state)"
                    variant="subtle"
                  />
                  <span
                    v-if="row.original.reason && row.original.state !== 'resolved'"
                    class="block text-sm text-muted"
                  >{{ t(reasonKey(row.original.reason)) }}</span>
                </template>
                <template #before-cell="{ row }">
                  {{ before(row.original) }}
                </template>
                <template #after-cell="{ row }">
                  <span>{{ after(row.original) }}</span>
                  <span
                    v-if="row.original.revised"
                    class="block text-sm text-muted"
                  >{{ t('huvela.pay.adjustments.detail.revised') }}</span>
                </template>
                <template #later-cell="{ row }">
                  <span v-if="(row.original.segments ?? []).length > 0">{{ t('huvela.pay.adjustments.detail.later_count', { count: (row.original.segments ?? []).length }, (row.original.segments ?? []).length) }}</span>
                  <span
                    v-if="row.original.closedPeriods > 0"
                    class="flex items-center gap-1 text-sm text-muted"
                  >
                    <UIcon
                      name="i-lucide-lock"
                      class="size-4"
                    />
                    {{ t('huvela.pay.adjustments.row.closed_periods', { count: row.original.closedPeriods }, row.original.closedPeriods) }}
                  </span>
                  <span
                    v-if="row.original.warnings.length > 0"
                    class="flex items-center gap-1 text-sm"
                  >
                    <UIcon
                      name="i-lucide-triangle-alert"
                      class="size-4"
                    />
                    {{ t('huvela.pay.adjustments.detail.warnings', { count: row.original.warnings.length }, row.original.warnings.length) }}
                  </span>
                </template>
                <template #actions-cell="{ row }">
                  <div class="flex justify-end">
                    <UButton
                      :label="data.can.revise ? t('huvela.pay.adjustments.detail.revise') : t('huvela.pay.adjustments.detail.explain')"
                      :aria-label="t('huvela.pay.adjustments.detail.open_row', { name: row.original.displayName })"
                      color="neutral"
                      variant="outline"
                      @click="openRow(row.original)"
                    />
                  </div>
                </template>
              </UTable>
            </template>
            <template #card="{ row }">
              <div class="flex flex-col gap-2">
                <span class="font-medium text-highlighted">{{ row.displayName }}</span>
                <UBadge
                  class="self-start"
                  :label="t(`huvela.pay.adjustments.row_states.${row.state}`)"
                  :color="rowColor(row.state)"
                  variant="subtle"
                />
                <span
                  v-if="row.reason && row.state !== 'resolved'"
                  class="text-sm text-muted"
                >{{ t(reasonKey(row.reason)) }}</span>
                <span class="text-sm">{{ t('huvela.pay.adjustments.detail.before_after', { before: before(row), after: after(row) }) }}</span>
                <UButton
                  class="self-start"
                  :label="data.can.revise ? t('huvela.pay.adjustments.detail.revise') : t('huvela.pay.adjustments.detail.explain')"
                  :aria-label="t('huvela.pay.adjustments.detail.open_row', { name: row.displayName })"
                  color="neutral"
                  variant="outline"
                  @click="openRow(row)"
                />
              </div>
            </template>
          </HuvelaTable>
          <ReviseRowForm
            v-model:open="rowOpen"
            :adjustment-id="data.id"
            :version="data.version"
            :row="opened"
            :can-revise="data.can.revise"
            @saved="adjustment.refresh()"
          />
          <WithdrawAdjustmentForm
            v-model:open="withdrawOpen"
            :adjustment-id="data.id"
            :version="data.version"
            :title="data.title"
            @saved="adjustment.refresh()"
          />
        </div>
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
