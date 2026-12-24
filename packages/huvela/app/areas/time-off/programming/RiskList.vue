<script setup lang="ts">
/**
 * Vacation at risk: every lot past an alert lead, worst first, with the latest notice date the
 * leads are measured against and the deadline. A table from `@3xl`, one block per person below. A
 * holder of the programming Permission places days from here.
 */
import { computed } from 'vue';
import { HuvelaTable } from '../../../kernel/screens';
import { useTimeFormat } from '../../../kernel/time';
import { BUCKET_COLOR } from './logic';
import type { RiskItem } from './types';

const props = withDefaults(defineProps<{ items: readonly RiskItem[]; canProgram?: boolean }>(), { canProgram: false });
const emit = defineEmits<{ program: [item: RiskItem] }>();

const { t } = useI18n();
const format = useTimeFormat();
const date = (value: string | null) => (value ? format.date(value) : '—');
const name = (item: RiskItem) => item.personName ?? t('huvela.time_off_programming.unknown_person');

const columns = computed(() => [
  { id: 'person', header: t('huvela.time_off_programming.risk.columns.person') },
  { id: 'bucket', header: t('huvela.time_off_programming.risk.columns.bucket') },
  { accessorKey: 'unprogrammedDays', header: t('huvela.time_off_programming.risk.columns.days') },
  { id: 'latestNotice', header: t('huvela.time_off_programming.risk.columns.latest_notice') },
  { id: 'useBy', header: t('huvela.time_off_programming.risk.columns.use_by') },
  { id: 'actions', header: '' },
]);

const rows = computed(() => [...props.items]);
</script>

<template>
  <HuvelaTable
    :data="rows"
    :caption="t('huvela.time_off_programming.risk.title')"
  >
    <template #table>
      <UTable
        :data="rows"
        :columns="columns"
        :caption="t('huvela.time_off_programming.risk.title')"
      >
        <template #person-cell="{ row }">
          <span class="font-medium text-highlighted">{{ name(row.original) }}</span>
        </template>
        <template #bucket-cell="{ row }">
          <UBadge
            :label="t(`huvela.time_off_programming.risk.buckets.${row.original.bucket}`)"
            :color="BUCKET_COLOR[row.original.bucket]"
            variant="subtle"
          />
        </template>
        <template #latestNotice-cell="{ row }">
          {{ row.original.bucket === 'cash_out_window_open' ? date(row.original.cashOutRequestBy) : date(row.original.latestNotice) }}
        </template>
        <template #useBy-cell="{ row }">
          {{ date(row.original.useBy) }}
        </template>
        <template #actions-cell="{ row }">
          <div
            v-if="canProgram && row.original.bucket !== 'cash_out_window_open'"
            class="flex justify-end"
          >
            <UButton
              :label="t('huvela.time_off_programming.actions.place')"
              :aria-label="t('huvela.time_off_programming.actions.place_for', { name: name(row.original) })"
              color="neutral"
              variant="outline"
              @click="emit('program', row.original)"
            />
          </div>
        </template>
      </UTable>
    </template>
    <template #card="{ row }">
      <div class="flex flex-col gap-1">
        <span class="font-medium text-highlighted">{{ name(row) }}</span>
        <UBadge
          class="self-start"
          :label="t(`huvela.time_off_programming.risk.buckets.${row.bucket}`)"
          :color="BUCKET_COLOR[row.bucket]"
          variant="subtle"
        />
        <span class="text-sm">{{ t('huvela.time_off_programming.risk.card.days', { days: row.unprogrammedDays }, Math.ceil(row.unprogrammedDays)) }}</span>
        <span class="text-sm text-muted">{{ t('huvela.time_off_programming.risk.card.latest_notice', { date: date(row.latestNotice) }) }}</span>
        <span class="text-sm text-muted">{{ t('huvela.time_off_programming.risk.card.use_by', { date: date(row.useBy) }) }}</span>
        <UButton
          v-if="canProgram && row.bucket !== 'cash_out_window_open'"
          class="self-start"
          :label="t('huvela.time_off_programming.actions.place')"
          color="neutral"
          variant="outline"
          @click="emit('program', row)"
        />
      </div>
    </template>
  </HuvelaTable>
</template>
