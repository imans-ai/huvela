<script setup lang="ts">
/**
 * The planner's worksheet: one row per participant of the planner's budget units and those below,
 * with the current pay, the Range Position, the guideline cell of the matrix for that row, an
 * editable percent per component of the review, the new pay and the budget effect recomputed as
 * cells change, the row's flags inline, and a justification. Each pool's budget meter recomputes
 * with the unsaved cells; the roll-up shows the units below.
 *
 * Keyboard: Tab moves between cells, Enter saves the row, Escape puts it back as saved. A row the
 * planner may not change (their own, a submitted sheet, a hidden proposal) is read-only, never
 * missing. After approval the rows to communicate carry "Mark communicated", which releases them.
 *
 * Desktop only: below `@3xl` the sheet is a read-only summary, one block per row.
 */
import { computed, reactive, ref, watch } from 'vue';
import { useAccess } from '../../../kernel/access';
import { HuvelaTable, useHuvelaCommand, useScreensFetch } from '../../../kernel/screens';
import { formatMoney } from '../structures/model';
import BudgetMeter from './BudgetMeter.vue';
import BudgetSplitForm from './BudgetSplitForm.vue';
import {
  type Component, FLAG_SEVERITY, type Meter, type PoolView, type ReviewRowView, type RowFlag, type WorksheetView, canEditRow, componentsOf, increaseOf, isPercent, previewConsumption,
  previewNewPay, withDrafts,
} from './model';
import SheetReturnForm from './SheetReturnForm.vue';

const props = defineProps<{ view: WorksheetView }>();
const emit = defineEmits<{ changed: [] }>();

const { t, locale } = useI18n();

interface Draft {
  components: Partial<Record<Component, string>>;
  justification: string;
  absoluteAmount: string;
}

const drafts = reactive<Record<string, Draft>>({});
const errors = reactive<Record<string, string>>({});
const features = 'huvela.compensation.reviews.features';
const access = useAccess();
const fetcher = useScreensFetch();
const exportError = ref('');
const exporting = ref(false);

async function download() {
  exporting.value = true;
  exportError.value = '';
  try {
    const result = await fetcher(`/api/huvela/ui/compensation/team/reviews/${props.view.review.id}/export`) as { csv: string; fileName: string };
    const url = URL.createObjectURL(new Blob([result.csv], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = result.fileName;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  catch {
    exportError.value = t(`${features}.export_failed`);
  }
  finally {
    exporting.value = false;
  }
}

const savedAbsolute = (row: ReviewRowView) => Object.keys(row.components ?? {}).length === 0 ? row.newAmount ?? '' : '';
const absoluteValid = (value: string) => /^\d{1,15}(\.\d{1,2})?$/.test(value);

function reset(row: ReviewRowView) {
  const components: Partial<Record<Component, string>> = {};
  for (const key of props.view.review.components) components[key] = row.components?.[key] ?? '';
  drafts[row.id] = { components, justification: row.justification ?? '', absoluteAmount: savedAbsolute(row) };
  Reflect.deleteProperty(errors, row.id);
}

watch(() => props.view.rows, (rows) => {
  for (const row of rows) reset(row);
}, { immediate: true });

const money = (amount: string | null | undefined, currency: string | null) => (amount && currency ? formatMoney(amount, currency, locale.value) : '—');

function draftOf(row: ReviewRowView): Draft {
  return drafts[row.id] ?? { components: {}, justification: '', absoluteAmount: '' };
}

function dirty(row: ReviewRowView): boolean {
  const draft = draftOf(row);
  const saved = row.components ?? {};
  return props.view.review.components.some(key => (draft.components[key] ?? '') !== (saved[key] ?? '')) || draft.justification !== (row.justification ?? '') || draft.absoluteAmount !== savedAbsolute(row);
}

function livePay(row: ReviewRowView): string | null {
  const current = row.baseline?.amount;
  if (!current) return null;
  if (!dirty(row)) return row.newAmount ?? null;
  const draft = draftOf(row);
  if (draft.absoluteAmount.trim()) return absoluteValid(draft.absoluteAmount.trim()) ? draft.absoluteAmount.trim() : row.newAmount ?? null;
  if (!props.view.review.components.every(key => isPercent(draft.components[key] ?? ''))) return row.newAmount ?? null;
  return previewNewPay(current, componentsOf(draft.components));
}

function liveConsumption(row: ReviewRowView): string | null {
  const current = row.baseline?.amount;
  const next = livePay(row);
  if (!current || !next) return null;
  return dirty(row) ? previewConsumption(current, next, row.baseline?.payUnit ?? null) : row.consumption ?? null;
}

/** Each pool of the viewer's own units, with the unsaved cells counted. */
const meters = computed(() => props.view.budgetUnits
  .flatMap(unit => unit.pools.map((pool) => {
    const changes = props.view.rows
      .filter(row => row.budgetUnitId === unit.id && row.currency === pool.currency && dirty(row))
      .map(row => ({ before: row.consumption ?? null, after: liveConsumption(row) }));
    const meter: Meter = withDrafts(pool.meter, changes);
    return { key: pool.id, label: t('huvela.compensation.reviews.worksheet.pool', { unit: unit.name, currency: pool.currency }), currency: pool.currency, meter, holdback: pool.holdback };
  })));

const below = computed(() => props.view.budgetUnits.filter(unit => !props.view.ownUnitIds.includes(unit.id)));
const splitting = ref<{ unitId: string; pool: PoolView } | null>(null);
const splitOpen = ref(false);
const childUnits = computed(() => props.view.budgetUnits.filter(unit => unit.parentId === splitting.value?.unitId));

function startSplit(unitId: string, pool: PoolView) {
  splitting.value = { unitId, pool };
  splitOpen.value = true;
}

const columns = computed(() => [
  { accessorKey: 'name', header: t('huvela.compensation.reviews.worksheet.person') },
  { id: 'current', header: t('huvela.compensation.reviews.worksheet.current') },
  { id: 'guideline', header: t('huvela.compensation.reviews.worksheet.guideline') },
  ...props.view.review.components.map(key => ({ id: `component-${key}`, header: t(`huvela.compensation.reviews.components.${key}`) })),
  { id: 'next', header: t('huvela.compensation.reviews.worksheet.new_pay') },
  { id: 'effect', header: t('huvela.compensation.reviews.worksheet.budget_effect') },
  { id: 'flags', header: t('huvela.compensation.reviews.worksheet.flags') },
  { id: 'justification', header: t('huvela.compensation.reviews.worksheet.justification') },
  { id: 'actions', header: '' },
]);

const propose = useHuvelaCommand<Record<string, unknown>, unknown>('POST', () => `/api/huvela/ui/compensation/team/review-rows/${acting.value ?? ''}/propose`);
const acting = ref<string | null>(null);

async function save(row: ReviewRowView) {
  if (!canEditRow(props.view, row) || !dirty(row)) return;
  const draft = draftOf(row);
  const amount = draft.absoluteAmount.trim();
  if (amount && !absoluteValid(amount)) {
    errors[row.id] = t('huvela.compensation.reviews.errors.absolute_amount');
    return;
  }
  if (!amount && !props.view.review.components.every(key => isPercent(draft.components[key] ?? ''))) {
    errors[row.id] = t('huvela.compensation.reviews.worksheet.percent_format');
    return;
  }
  acting.value = row.id;
  const done = await propose.run({ components: amount ? {} : componentsOf(draft.components), absoluteAmount: amount || null,
    planningBand: row.planningBand, newJobId: row.newJobId, justification: draft.justification.trim() || null }, { expectedVersion: row.version });
  acting.value = null;
  if (!done) {
    errors[row.id] = propose.message ?? '';
    return;
  }
  Reflect.deleteProperty(errors, row.id);
  emit('changed');
}

function onKey(event: KeyboardEvent, row: ReviewRowView) {
  if (event.key === 'Enter') {
    event.preventDefault();
    void save(row);
  }
  if (event.key === 'Escape') {
    event.preventDefault();
    reset(row);
  }
}

const flagsOf = (row: ReviewRowView): readonly RowFlag[] => row.flags ?? [];
const goalLine = (row: ReviewRowView): string | null => {
  const goals = props.view.goals;
  if (goals.status !== 'supported') return null;
  const results = goals.byRelationship[row.relationshipId] ?? [];
  if (results.length === 0) return null;
  const measured = results.filter(result => result.attainment !== null).length;
  return t('huvela.compensation.reviews.worksheet.goals', { measured, total: results.length });
};

const submit = useHuvelaCommand<Record<string, never>, unknown>('POST', () => `/api/huvela/ui/compensation/team/review-sheets/${sheetActing.value ?? ''}/submit`);
const sheetActing = ref<string | null>(null);
const sheetError = ref<string | null>(null);

async function submitSheet(sheet: { id: string; version: number }) {
  sheetActing.value = sheet.id;
  sheetError.value = null;
  const done = await submit.run({}, { expectedVersion: sheet.version });
  sheetActing.value = null;
  if (!done) {
    sheetError.value = submit.message ?? null;
    return;
  }
  emit('changed');
}

const returning = ref<{ id: string; version: number; unit: string } | null>(null);
const returnOpen = ref(false);
function startReturn(sheet: { id: string; version: number }, unit: string) {
  returning.value = { ...sheet, unit };
  returnOpen.value = true;
}

const toCommunicate = computed(() => props.view.rows.filter(row => row.landing === 'ready'));
const communicate = useHuvelaCommand<{ participantIds: string[] }, unknown>('POST', () => '/api/huvela/ui/compensation/team/review-rows/communicate');
const communicateError = ref<string | null>(null);

async function markCommunicated(row: ReviewRowView) {
  communicateError.value = null;
  const done = await communicate.run({ participantIds: [row.id] });
  if (!done) {
    communicateError.value = communicate.message ?? null;
    return;
  }
  emit('changed');
}
</script>

<template>
  <div class="flex flex-col gap-6">
    <div
      v-if="access.mayUse('huvela.compensation.export')"
      class="hidden flex-wrap gap-2 @3xl:flex"
    >
      <UButton
        :label="t(`${features}.export`)"
        :loading="exporting"
        color="neutral"
        variant="outline"
        icon="i-lucide-download"
        @click="download"
      />
      <ImansFormError :message="exportError" />
    </div>
    <div class="grid gap-4 @3xl:grid-cols-2">
      <div
        v-for="item in meters"
        :key="item.key"
      >
        <BudgetMeter
          :meter="item.meter"
          :currency="item.currency"
          :label="item.label"
        />
        <p
          v-if="item.holdback && Number(item.holdback) > 0"
          class="text-sm text-muted"
        >
          {{ t(`${features}.held`, { amount: money(item.holdback, item.currency) }) }}
        </p>
      </div>
    </div>
    <ImansFormError :message="sheetError" />
    <ul
      class="flex flex-col divide-y divide-default rounded-md border border-default"
      :aria-label="t('huvela.compensation.reviews.worksheet.sheets')"
    >
      <li
        v-for="unit in view.budgetUnits"
        :key="unit.id"
        class="flex min-h-16 flex-wrap items-center gap-3 px-4 py-3"
      >
        <div class="flex min-w-0 flex-1 flex-col">
          <span class="font-medium text-highlighted">{{ unit.name }}</span>
          <span class="text-sm text-muted">{{ t('huvela.compensation.reviews.worksheet.planner', { name: unit.plannerName }) }} · {{ t('huvela.compensation.reviews.worksheet.row_count', { count: unit.rows }, unit.rows) }}</span>
          <span
            v-if="unit.sheet?.returnNote"
            class="text-sm text-warning"
          >{{ t('huvela.compensation.reviews.worksheet.returned_note', { note: unit.sheet.returnNote }) }}</span>
        </div>
        <UBadge
          v-if="unit.sheet"
          :label="t(`huvela.compensation.reviews.sheet_states.${unit.sheet.state}`)"
          :color="unit.sheet.state === 'returned' ? 'warning' : unit.sheet.state === 'open' ? 'neutral' : 'success'"
          variant="subtle"
        />
        <span
          v-for="rolled in unit.rollUp"
          :key="rolled.currency"
          class="text-sm tabular-nums text-muted"
        >{{ t('huvela.compensation.reviews.worksheet.rolled', { proposed: money(rolled.meter.proposed, rolled.currency), authorised: money(rolled.meter.authorised, rolled.currency) }) }}</span>
        <UButton
          v-for="pool in view.ownUnitIds.includes(unit.id) && (view.review.state === 'planning' || view.review.state === 'calibration') && view.budgetUnits.some((child) => child.parentId === unit.id) ? unit.pools : []"
          :key="pool.id"
          class="hidden @3xl:inline-flex"
          :label="t(`${features}.split_currency`, { currency: pool.currency })"
          color="neutral"
          variant="outline"
          @click="startSplit(unit.id, pool)"
        />
        <UButton
          v-if="unit.sheet && view.review.state === 'planning' && (unit.sheet.state === 'open' || unit.sheet.state === 'returned')"
          :label="t('huvela.compensation.reviews.worksheet.submit_sheet')"
          icon="i-lucide-send"
          :loading="sheetActing === unit.sheet.id"
          @click="submitSheet(unit.sheet)"
        />
        <UButton
          v-if="unit.sheet && below.some(item => item.id === unit.id) && view.review.state === 'planning' && unit.sheet.state === 'submitted'"
          :label="t('huvela.compensation.reviews.worksheet.return_sheet')"
          color="neutral"
          variant="outline"
          @click="startReturn(unit.sheet, unit.name)"
        />
      </li>
    </ul>
    <BudgetSplitForm
      v-if="splitting"
      :key="splitting.pool.id"
      v-model:open="splitOpen"
      :pool="splitting.pool"
      :units="childUnits"
      @saved="emit('changed')"
    />
    <HuvelaTable
      :data="view.rows"
      :caption="t('huvela.compensation.reviews.worksheet.caption')"
    >
      <template #table>
        <UTable
          :data="[...view.rows]"
          :columns="columns"
          :caption="t('huvela.compensation.reviews.worksheet.caption')"
        >
          <template #name-cell="{ row }">
            <div class="flex flex-col">
              <span class="font-medium text-highlighted">{{ row.original.name }}</span>
              <span
                v-if="row.original.routedUpward"
                class="text-xs text-muted"
              >{{ t('huvela.compensation.reviews.worksheet.routed_upward') }}</span>
              <span
                v-if="goalLine(row.original)"
                class="text-xs text-muted"
              >{{ goalLine(row.original) }}</span>
              <span
                v-for="award in row.original.linkedAwards ?? []"
                :key="award.id"
                class="text-xs text-muted"
              >{{ t(`${features}.award`, { amount: money(award.amount, award.currency), date: award.payment }) }}</span>
            </div>
          </template>
          <template #current-cell="{ row }">
            <div class="flex flex-col tabular-nums">
              <span>{{ money(row.original.baseline?.amount, row.original.currency) }}</span>
              <span
                v-if="row.original.baseline?.rangePosition"
                class="text-xs text-muted"
              >{{ t('huvela.compensation.reviews.worksheet.position', { position: Math.round(Number(row.original.baseline.rangePosition) * 100) }) }}</span>
            </div>
          </template>
          <template #guideline-cell="{ row }">
            <span
              v-if="row.original.guidance?.cell"
              class="text-sm tabular-nums"
            >{{ t('huvela.compensation.reviews.worksheet.cell', { min: row.original.guidance.cell.min, target: row.original.guidance.proratedTarget ?? row.original.guidance.cell.target, max: row.original.guidance.cell.max }) }}</span>
            <span
              v-else
              class="text-sm text-muted"
            >—</span>
          </template>
          <template
            v-for="key in view.review.components"
            :key="key"
            #[`component-${key}-cell`]="{ row }"
          >
            <UInput
              v-if="canEditRow(view, row.original) && drafts[row.original.id]"
              v-model="drafts[row.original.id]!.components[key]"
              :disabled="Boolean(draftOf(row.original).absoluteAmount.trim())"
              class="w-24"
              inputmode="decimal"
              :aria-label="t('huvela.compensation.reviews.worksheet.component_of', { component: t(`huvela.compensation.reviews.components.${key}`), name: row.original.name })"
              @keydown="onKey($event, row.original)"
            />
            <span
              v-else
              class="tabular-nums"
            >{{ row.original.components?.[key] ? `${row.original.components[key]}%` : '—' }}</span>
          </template>
          <template #next-cell="{ row }">
            <div class="flex flex-col tabular-nums">
              <UInput
                v-if="canEditRow(view, row.original) && drafts[row.original.id]"
                v-model="drafts[row.original.id]!.absoluteAmount"
                inputmode="decimal"
                :aria-label="t(`${features}.absolute_pay`)"
                :placeholder="t(`${features}.absolute_pay`)"
                @keydown="onKey($event, row.original)"
              />
              <span>{{ money(livePay(row.original), row.original.currency) }}</span>
              <span
                v-if="increaseOf(row.original.baseline?.amount, livePay(row.original))"
                class="text-xs text-muted"
              >{{ t('huvela.compensation.reviews.worksheet.increase', { percent: increaseOf(row.original.baseline?.amount, livePay(row.original)) }) }}</span>
            </div>
          </template>
          <template #effect-cell="{ row }">
            <span class="tabular-nums">{{ money(liveConsumption(row.original), row.original.currency) }}</span>
          </template>
          <template #flags-cell="{ row }">
            <div class="flex flex-wrap gap-1">
              <UBadge
                v-for="flag in flagsOf(row.original)"
                :key="flag"
                :label="t(`huvela.compensation.reviews.flags.${flag}`)"
                :color="FLAG_SEVERITY[flag] === 'warning' ? 'warning' : 'neutral'"
                :icon="FLAG_SEVERITY[flag] === 'warning' ? 'i-lucide-triangle-alert' : 'i-lucide-info'"
                variant="subtle"
              />
              <UBadge
                v-if="row.original.protectedLeave"
                :label="t('huvela.compensation.reviews.flags.protected_leave')"
                color="neutral"
                icon="i-lucide-shield"
                variant="subtle"
              />
            </div>
          </template>
          <template #justification-cell="{ row }">
            <UInput
              v-if="canEditRow(view, row.original) && drafts[row.original.id]"
              v-model="drafts[row.original.id]!.justification"
              class="w-56"
              maxlength="2000"
              :aria-label="t('huvela.compensation.reviews.worksheet.justification_of', { name: row.original.name })"
              @keydown="onKey($event, row.original)"
            />
            <span
              v-else
              class="text-sm text-muted"
            >{{ row.original.justification ?? '—' }}</span>
          </template>
          <template #actions-cell="{ row }">
            <div class="flex flex-col items-end gap-1">
              <UButton
                v-if="canEditRow(view, row.original)"
                :label="t('huvela.compensation.reviews.worksheet.save')"
                :disabled="!dirty(row.original)"
                :loading="acting === row.original.id"
                @click="save(row.original)"
              />
              <UButton
                v-if="row.original.landing === 'ready'"
                :label="t('huvela.compensation.reviews.worksheet.communicate')"
                icon="i-lucide-message-circle"
                color="neutral"
                variant="outline"
                @click="markCommunicated(row.original)"
              />
              <span
                v-if="errors[row.original.id]"
                class="text-xs text-error"
              >{{ errors[row.original.id] }}</span>
            </div>
          </template>
        </UTable>
      </template>
      <template #card="{ row }">
        <div class="flex min-h-16 flex-col gap-1">
          <span class="font-medium text-highlighted">{{ row.name }}</span>
          <span class="text-sm tabular-nums text-muted">{{ money(row.baseline?.amount, row.currency) }} → {{ money(row.newAmount, row.currency) }}</span>
          <span
            v-if="flagsOf(row).length > 0"
            class="text-xs text-muted"
          >{{ flagsOf(row).map(flag => t(`huvela.compensation.reviews.flags.${flag}`)).join(' · ') }}</span>
          <span class="text-xs text-muted">{{ t('huvela.compensation.reviews.worksheet.desktop_only') }}</span>
        </div>
      </template>
    </HuvelaTable>
    <section
      v-if="toCommunicate.length > 0"
      class="flex flex-col gap-2"
      :aria-label="t('huvela.compensation.reviews.worksheet.to_communicate')"
    >
      <h2 class="font-medium text-highlighted">
        {{ t('huvela.compensation.reviews.worksheet.to_communicate') }}
      </h2>
      <ImansFormError :message="communicateError" />
      <ul class="flex flex-col divide-y divide-default">
        <li
          v-for="row in toCommunicate"
          :key="row.id"
          class="flex min-h-16 flex-wrap items-center gap-3 py-2"
        >
          <span class="flex-1">{{ row.name }}</span>
          <UButton
            :label="t('huvela.compensation.reviews.worksheet.communicate')"
            icon="i-lucide-message-circle"
            @click="markCommunicated(row)"
          />
        </li>
      </ul>
    </section>
    <SheetReturnForm
      v-if="returning"
      v-model:open="returnOpen"
      :sheet="returning"
      @saved="emit('changed')"
    />
  </div>
</template>
