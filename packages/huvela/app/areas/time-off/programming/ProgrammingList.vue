<script setup lang="ts">
/**
 * Programmings as large rows (For me, My team, HR's lists): the periods, the state, what waits for
 * whom. A row links to the programming's page when `linkBase` is given, else its actions are the
 * page's (`act`).
 */
import { useTimeFormat } from '../../../kernel/time';
import { STATE_COLOR } from './logic';
import type { ProgrammingRow } from './types';

withDefaults(defineProps<{ items: readonly ProgrammingRow[]; linkBase?: string | null; showPerson?: boolean }>(), { linkBase: null, showPerson: false });
const emit = defineEmits<{ act: [item: ProgrammingRow] }>();

const { t } = useI18n();
const format = useTimeFormat();
const periodsOf = (item: ProgrammingRow) => item.periods.map(period => `${format.date(period.startsOn)} – ${format.date(period.endsOn)}`).join(' · ');
</script>

<template>
  <ul class="flex flex-col divide-y divide-default">
    <li
      v-for="item in items"
      :key="item.id"
      class="flex min-h-16 flex-col gap-1 py-3 @3xl:flex-row @3xl:items-center @3xl:justify-between"
    >
      <div class="flex flex-col gap-1">
        <span
          v-if="showPerson"
          class="font-medium text-highlighted"
        >{{ item.personName ?? t('huvela.time_off_programming.unknown_person') }}</span>
        <span>{{ periodsOf(item) }}</span>
        <span
          v-if="item.soldDays > 0"
          class="text-sm text-muted"
        >{{ t('huvela.time_off_programming.list.sold', { days: item.soldDays }, item.soldDays) }}</span>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <UBadge
          :label="t(`huvela.time_off_programming.states.${item.state}`)"
          :color="STATE_COLOR[item.state]"
          variant="subtle"
        />
        <UButton
          v-if="linkBase"
          :to="`${linkBase}/${item.id}`"
          :label="t('huvela.time_off_programming.actions.open')"
          color="neutral"
          variant="outline"
        />
        <UButton
          v-else-if="item.state === 'awaiting_acceptance' || item.state === 'draft' || item.state === 'returned' || item.state === 'pending'"
          :label="t(`huvela.time_off_programming.actions.${item.state === 'awaiting_acceptance' ? 'review_and_accept' : 'manage'}`)"
          color="primary"
          variant="soft"
          @click="emit('act', item)"
        />
      </div>
    </li>
  </ul>
</template>
