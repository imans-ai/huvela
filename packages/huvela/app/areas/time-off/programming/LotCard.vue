<script setup lang="ts">
/**
 * One lot of statutory vacation in plain sentences: how many days there are to take and by when
 * they must start, what is still being earned, what may be sold and by when. The statutory names of
 * the periods sit under "details". Reserved, programmed and sold days are shown apart. Works at
 * phone width.
 */
import { computed } from 'vue';
import { useTimeFormat } from '../../../kernel/time';
import { BUCKET_COLOR, packKey, regimeKey } from './logic';
import type { LotRow } from './types';

const props = defineProps<{ lot: LotRow; showActions?: boolean }>();
const emit = defineEmits<{ place: [lot: LotRow] }>();

const { t } = useI18n();
const format = useTimeFormat();
const date = (value: string | null) => (value ? format.date(value) : '—');

const headline = computed(() => {
  const { lot } = props;
  if (lot.state === 'accruing') return t('huvela.time_off_programming.lot.accruing', { days: lot.earned }, Math.ceil(lot.earned));
  if (lot.state === 'needs_review') return t('huvela.time_off_programming.lot.needs_review');
  if (lot.state === 'forfeited' || lot.state === 'expired' || lot.state === 'closed') return t(`huvela.time_off_programming.lot.states.${lot.state}`);
  return t('huvela.time_off_programming.lot.available', { days: lot.available }, Math.ceil(lot.available));
});

const startBy = computed(() => (props.lot.state === 'vested' && props.lot.available > 0 && props.lot.risk.latestStart
  ? t('huvela.time_off_programming.lot.start_by', { date: date(props.lot.risk.latestStart) })
  : null));
</script>

<template>
  <UCard>
    <div class="flex flex-col gap-3">
      <div class="flex flex-wrap items-start justify-between gap-2">
        <p class="font-medium text-highlighted">
          {{ headline }}
        </p>
        <UBadge
          v-if="lot.risk.bucket"
          :label="t(`huvela.time_off_programming.risk.buckets.${lot.risk.bucket}`)"
          :color="BUCKET_COLOR[lot.risk.bucket]"
          variant="subtle"
        />
      </div>
      <p
        v-if="startBy"
        class="text-default"
      >
        {{ startBy }}
      </p>
      <p
        v-if="lot.state === 'vested' && lot.available > 0"
        class="text-muted"
      >
        {{ t(regimeKey(lot.regimeCode, 'split_rule')) }}
      </p>
      <p
        v-if="lot.cashOut && lot.cashOut.maxDays > 0 && lot.cashOut.requestBy"
        class="text-muted"
      >
        {{ t('huvela.time_off_programming.lot.cash_out', { days: lot.cashOut.maxDays, date: date(lot.cashOut.requestBy) }, lot.cashOut.maxDays) }}
      </p>
      <dl class="grid grid-cols-2 gap-2 @3xl:grid-cols-4">
        <div>
          <dt class="text-sm text-muted">
            {{ t('huvela.time_off_programming.lot.figures.taken') }}
          </dt>
          <dd>{{ lot.taken }}</dd>
        </div>
        <div>
          <dt class="text-sm text-muted">
            {{ t('huvela.time_off_programming.lot.figures.scheduled') }}
          </dt>
          <dd>{{ lot.scheduled }}</dd>
        </div>
        <div>
          <dt class="text-sm text-muted">
            {{ t('huvela.time_off_programming.lot.figures.reserved') }}
          </dt>
          <dd>{{ lot.reserved }}</dd>
        </div>
        <div>
          <dt class="text-sm text-muted">
            {{ t('huvela.time_off_programming.lot.figures.sold') }}
          </dt>
          <dd>{{ lot.sold }}</dd>
        </div>
      </dl>
      <UCollapsible>
        <UButton
          :label="t('huvela.time_off_programming.lot.details')"
          color="neutral"
          variant="link"
          trailing-icon="i-lucide-chevron-down"
        />
        <template #content>
          <dl class="flex flex-col gap-1 pt-2 text-sm">
            <div>
              <dt class="text-muted">
                {{ t(packKey(lot.regimeCode, 'details.acquisition')) }}
              </dt>
              <dd>{{ date(lot.earnFrom) }} – {{ date(lot.earnTo) }}</dd>
            </div>
            <div v-if="lot.useBy">
              <dt class="text-muted">
                {{ t(packKey(lot.regimeCode, 'details.concession')) }}
              </dt>
              <dd>{{ date(lot.availableFrom) }} – {{ date(lot.useBy) }}</dd>
            </div>
            <div
              v-for="line in lot.basis"
              :key="line.key"
            >
              <dd>{{ t(line.key, line.params ?? {}) }}</dd>
            </div>
          </dl>
        </template>
      </UCollapsible>
      <div
        v-if="showActions && lot.state === 'vested' && lot.available > 0"
        class="flex justify-end"
      >
        <UButton
          :label="t('huvela.time_off_programming.actions.place')"
          icon="i-lucide-calendar-plus"
          color="primary"
          @click="emit('place', lot)"
        />
      </div>
    </div>
  </UCard>
</template>
