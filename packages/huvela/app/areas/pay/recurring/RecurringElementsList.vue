<script setup lang="ts">
/**
 * Recurring Pay Elements as a list: the element, its terms, where it comes from (a Movement, or a
 * command's origin with the decision it executes), the days it runs and its status. Terms the
 * viewer's rule does not cover show as a dash with the reason. Used by the Recurring elements page
 * (with the person and the actions), the Pay tab and "My pay".
 *
 * Phone: one block per line (`HuvelaTable`), actions at the default size.
 */
import { computed } from 'vue';
import { HuvelaTable, blankTableHeader } from '../../../kernel/screens';
import { useTimeFormat } from '../../../kernel/time';
import { type RecurringView, termsState } from './types';

const props = withDefaults(defineProps<{
  rows: readonly RecurringView[];
  /** Show who each line is about (the page across people). */
  showPerson?: boolean;
  /** Offer change and end on lines written by commands. */
  manage?: boolean;
}>(), {
  showPerson: false,
  manage: false,
});
const emit = defineEmits<{ change: [row: RecurringView]; end: [row: RecurringView] }>();

const { t, locale } = useI18n();
const format = useTimeFormat();

/** A decimal the server keeps (`1400.00`) as the reader writes numbers; what is not a number, as it is. */
const decimal = (value: string) => (/^-?\d+(?:\.\d+)?$/.test(value) ? new Intl.NumberFormat(locale.value, { maximumFractionDigits: 4 }).format(Number(value)) : value);

const nameOf = (row: RecurringView) => row.elementNames[locale.value] ?? (row.elementLabelKey ? t(row.elementLabelKey) : row.elementCode);

function termsText(row: RecurringView): string {
  if (!row.terms) return '—';
  const terms = termsState(row.terms, row.terms.kind);
  if (terms.kind === 'fixed_amount') return decimal(terms.amount);
  if (terms.kind === 'rate_of_base') return t('huvela.pay.recurring.terms.rate_of_base', { percent: decimal(terms.percent) });
  if (terms.kind === 'quantity_times_unit') return t('huvela.pay.recurring.terms.quantity_times_unit', { quantity: decimal(terms.quantity), value: decimal(terms.unitValue) });
  return t('huvela.pay.recurring.terms.table_lookup', { parameter: terms.parameter });
}

function periodText(row: RecurringView): string {
  if (!row.from) return '—';
  return row.to ? t('huvela.pay.recurring.list.period_closed', { from: format.date(row.from), to: format.date(row.to) }) : t('huvela.pay.recurring.list.period_open', { from: format.date(row.from) });
}

const originText = (row: RecurringView) => t(`huvela.pay.recurring.origins.${row.origin}`);
const statusColor = (row: RecurringView) => (row.status === 'active' ? 'success' : row.status === 'scheduled' ? 'info' : 'neutral');
const canManage = (row: RecurringView) => props.manage && row.channel === 'command' && row.status !== 'ended';

const columns = computed(() => [
  ...(props.showPerson ? [{ accessorKey: 'personName', header: t('huvela.pay.recurring.list.person') }] : []),
  { id: 'element', header: t('huvela.pay.recurring.list.element') },
  { id: 'terms', header: t('huvela.pay.recurring.list.terms') },
  { id: 'origin', header: t('huvela.pay.recurring.list.origin') },
  { id: 'period', header: t('huvela.pay.recurring.list.period') },
  { id: 'status', header: t('huvela.pay.recurring.list.status') },
  ...(props.manage ? [{ id: 'actions', header: blankTableHeader }] : []),
]);
</script>

<template>
  <HuvelaTable
    :data="rows"
    :caption="t('huvela.pay.nav.recurring')"
  >
    <template #table>
      <UTable
        :data="[...rows]"
        :columns="columns"
        :caption="t('huvela.pay.nav.recurring')"
      >
        <template #personName-cell="{ row }">
          {{ row.original.personName ?? '—' }}
        </template>
        <template #element-cell="{ row }">
          <span class="font-medium text-highlighted">{{ nameOf(row.original) }}</span>
          <span class="block text-sm text-muted">{{ t(`huvela.pay.recurring.element_kinds.${row.original.elementKind ?? 'earning'}`) }}</span>
        </template>
        <template #terms-cell="{ row }">
          <span>{{ termsText(row.original) }}</span>
          <span
            v-if="!row.original.terms"
            class="block text-sm text-muted"
          >{{ t('huvela.pay.recurring.list.terms_hidden') }}</span>
        </template>
        <template #origin-cell="{ row }">
          <span>{{ originText(row.original) }}</span>
          <span
            v-if="row.original.decisionRef"
            class="block text-sm text-muted"
          >{{ row.original.decisionRef }}</span>
        </template>
        <template #period-cell="{ row }">
          {{ periodText(row.original) }}
        </template>
        <template #status-cell="{ row }">
          <UBadge
            :label="t(`huvela.pay.recurring.statuses.${row.original.status}`)"
            :color="statusColor(row.original)"
            variant="subtle"
          />
        </template>
        <template #actions-cell="{ row }">
          <div
            v-if="canManage(row.original)"
            class="flex justify-end gap-2"
          >
            <UButton
              :label="t('huvela.pay.recurring.change.open')"
              :aria-label="t('huvela.pay.recurring.change.open_named', { name: nameOf(row.original) })"
              color="neutral"
              variant="outline"
              @click="emit('change', row.original)"
            />
            <UButton
              :label="t('huvela.pay.recurring.end.open')"
              :aria-label="t('huvela.pay.recurring.end.open_named', { name: nameOf(row.original) })"
              color="neutral"
              variant="outline"
              @click="emit('end', row.original)"
            />
          </div>
        </template>
      </UTable>
    </template>
    <template #card="{ row }">
      <div class="flex flex-col gap-2">
        <span class="font-medium text-highlighted">{{ nameOf(row) }}</span>
        <span
          v-if="showPerson"
          class="text-sm text-muted"
        >{{ row.personName ?? '—' }}</span>
        <span>{{ termsText(row) }}</span>
        <span class="text-sm text-muted">{{ originText(row) }} · {{ periodText(row) }}</span>
        <UBadge
          class="self-start"
          :label="t(`huvela.pay.recurring.statuses.${row.status}`)"
          :color="statusColor(row)"
          variant="subtle"
        />
        <div
          v-if="canManage(row)"
          class="flex flex-wrap gap-2"
        >
          <UButton
            :label="t('huvela.pay.recurring.change.open')"
            :aria-label="t('huvela.pay.recurring.change.open_named', { name: nameOf(row) })"
            color="neutral"
            variant="outline"
            @click="emit('change', row)"
          />
          <UButton
            :label="t('huvela.pay.recurring.end.open')"
            :aria-label="t('huvela.pay.recurring.end.open_named', { name: nameOf(row) })"
            color="neutral"
            variant="outline"
            @click="emit('end', row)"
          />
        </div>
      </div>
    </template>
  </HuvelaTable>
</template>
