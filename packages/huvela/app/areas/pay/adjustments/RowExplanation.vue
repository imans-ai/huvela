<script setup lang="ts">
/**
 * One row of a Collective Adjustment explained: why it is left for review or excluded, how the pack
 * reached the proposed amount (line by line, the clause's terms with their numbers), the base pay
 * before and after on the data-base and in every later interval it rebuilds (`DiffPane`), the
 * earlier raises it offsets, the closed periods it touches, other areas' warnings and the revision
 * note. Amounts the viewer may not read are a stated placeholder, never a gap.
 */
import { computed } from 'vue';
import { DiffPane } from '../../../kernel/visual';
import { useTimeFormat } from '../../../kernel/time';
import { type AdjustmentRow, explanationKey, reasonKey, rowGroups } from './types';

const props = defineProps<{ row: AdjustmentRow }>();

const { t, locale } = useI18n();
const format = useTimeFormat();

const money = (amount: string) => (props.row.currency
  ? new Intl.NumberFormat(locale.value, { style: 'currency', currency: props.row.currency }).format(Number(amount))
  : amount);

const amountsHidden = computed(() => props.row.hidden.includes('proposedAmount') || props.row.hidden.includes('oldAmount'));

/** Dates and amounts in a line's parameters, as the reader reads them. */
function lineParams(params: Readonly<Record<string, string>>): Record<string, string> {
  const out: Record<string, string> = { ...params };
  if (params.date) out.date = format.date(params.date);
  if (params.amount) out.amount = money(params.amount);
  if (params.upTo) out.upTo = money(params.upTo);
  if (params.above) out.above = money(params.above);
  if (params.month) out.month = new Intl.DateTimeFormat(locale.value, { month: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(2026, Number(params.month) - 1, 1)));
  return out;
}

const groups = computed(() => rowGroups(props.row, {
  dataBase: t('huvela.pay.adjustments.row.on_data_base'),
  interval: from => t('huvela.pay.adjustments.row.interval_from', { date: format.date(from) }),
  amount: props.row.payUnit ? t(`huvela.pay.base.units.${props.row.payUnit}`) : t('huvela.pay.adjustments.row.amount'),
}, money));
</script>

<template>
  <div class="flex flex-col gap-4">
    <UAlert
      v-if="row.reason && row.state !== 'resolved'"
      :color="row.state === 'needs_review' ? 'warning' : 'neutral'"
      variant="subtle"
      :icon="row.state === 'needs_review' ? 'i-lucide-circle-help' : 'i-lucide-circle-slash'"
      :title="t(`huvela.pay.adjustments.row_states.${row.state}`)"
      :description="t(reasonKey(row.reason))"
    />
    <UAlert
      v-if="row.leaver && row.endedOn"
      color="info"
      variant="subtle"
      icon="i-lucide-log-out"
      :title="t('huvela.pay.adjustments.row.leaver_title')"
      :description="t('huvela.pay.adjustments.row.leaver_description', { date: format.date(row.endedOn) })"
    />
    <p
      v-if="amountsHidden"
      class="text-sm text-muted"
    >
      {{ t('huvela.pay.adjustments.row.hidden') }}
    </p>
    <template v-else>
      <section
        v-if="(row.explanation ?? []).length > 0"
        class="flex flex-col gap-2"
      >
        <h3 class="text-sm font-medium text-highlighted">
          {{ t('huvela.pay.adjustments.row.how') }}
        </h3>
        <ol class="flex list-decimal flex-col gap-1 ps-5 text-sm">
          <li
            v-for="(line, index) in row.explanation"
            :key="index"
          >
            {{ t(explanationKey(line), lineParams(line.params)) }}
          </li>
        </ol>
      </section>
      <DiffPane
        :groups="groups"
        :collapsed-unchanged="false"
        :before-label="t('huvela.pay.adjustments.row.before')"
        :after-label="t('huvela.pay.adjustments.row.after')"
      />
      <section
        v-if="(row.offsets ?? []).length > 0"
        class="flex flex-col gap-1 text-sm"
      >
        <h3 class="font-medium text-highlighted">
          {{ t('huvela.pay.adjustments.row.offsets') }}
        </h3>
        <p
          v-for="offset in row.offsets"
          :key="offset.from"
        >
          {{ t('huvela.pay.adjustments.row.offset_line', { date: format.date(offset.from), amount: money(offset.amount) }) }}
        </p>
      </section>
    </template>
    <p
      v-if="row.closedPeriods > 0"
      class="flex items-center gap-2 text-sm"
    >
      <UIcon
        name="i-lucide-lock"
        class="size-4 shrink-0"
      />
      <span>{{ t('huvela.pay.adjustments.row.closed_periods', { count: row.closedPeriods }, row.closedPeriods) }}</span>
    </p>
    <ul
      v-if="row.warnings.length > 0"
      class="flex flex-col gap-1 text-sm"
    >
      <li
        v-for="(warning, index) in row.warnings"
        :key="index"
        class="flex items-center gap-2"
      >
        <UIcon
          name="i-lucide-triangle-alert"
          class="size-4 shrink-0"
        />
        <span>{{ t(warning.labelKey, { ...warning.params }) }}</span>
      </li>
    </ul>
    <p
      v-if="row.note"
      class="text-sm"
    >
      {{ t('huvela.pay.adjustments.row.note', { note: row.note }) }}
    </p>
  </div>
</template>
