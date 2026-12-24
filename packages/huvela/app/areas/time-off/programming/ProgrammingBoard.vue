<script setup lang="ts">
/**
 * The programming board: people as lanes over the range, each lot a dashed bar from its earning
 * date to its use-by date with a marker on the last day its vacation can start, programmed periods
 * solid (striped past the deadline) and other absences without a reason, so the risk is seen
 * without opening anything. Below `@3xl` the lanes become the timeline's own list by day. The list
 * twin below carries the same lots, with "place a period" for each: placing opens the form, which
 * runs the checks live and shows the review before anything is sent (nothing is written from the
 * picture).
 */
import { computed, ref } from 'vue';
import { useTimeFormat } from '../../../kernel/time';
import { LaneTimeline, fitScale, useLaneTimelineCopy } from '../../../kernel/visual';
import LotCard from './LotCard.vue';
import { boardLanes, dayAfter } from './logic';
import type { BoardRow, BoardView, LotRow } from './types';

const props = defineProps<{ board: BoardView }>();
const emit = defineEmits<{ place: [row: BoardRow, lot: LotRow | null] }>();

const { t } = useI18n();
const format = useTimeFormat();
const copy = useLaneTimelineCopy(() => t('huvela.time_off_programming.board.caption'));
const focused = ref<string>();

const name = (row: BoardRow) => row.personName ?? t('huvela.time_off_programming.unknown_person');

const picture = computed(() => {
  const range = { from: props.board.from, to: dayAfter(props.board.to) };
  const lanes = boardLanes(props.board.rows, {
    person: name,
    lot: lot => t('huvela.time_off_programming.board.lot', { sequence: lot.sequence, days: lot.available }, lot.available),
    lotDetails: lot => [
      ...(lot.useBy ? [t('huvela.time_off_programming.board.deadline', { date: format.date(lot.useBy) })] : []),
      ...(lot.risk.bucket ? [t(`huvela.time_off_programming.risk.buckets.${lot.risk.bucket}`)] : []),
    ],
    period: period => t('huvela.time_off_programming.board.period', { days: period.days }, period.days),
    late: days => t('huvela.time_off_programming.board.late', { days }, days),
    away: t('huvela.time_off_programming.board.away'),
    mustStart: lot => t('huvela.time_off_programming.board.must_start', { sequence: lot.sequence }),
  });
  return { range, lanes, scale: fitScale(range) };
});
</script>

<template>
  <div class="@container flex flex-col gap-6">
    <LaneTimeline
      v-model:focused="focused"
      :lanes="picture.lanes"
      :scale="picture.scale"
      :range="picture.range"
      :copy="copy"
    />
    <ul
      role="list"
      class="flex flex-col gap-4"
      :aria-label="t('huvela.time_off_programming.board.list')"
    >
      <li
        v-for="row in board.rows"
        :key="row.relationshipId"
        class="flex flex-col gap-2"
      >
        <h3 class="font-heading text-sm font-semibold text-highlighted">
          {{ name(row) }}
        </h3>
        <div class="grid gap-2 @3xl:grid-cols-2">
          <LotCard
            v-for="lot in row.lots"
            :key="lot.id"
            :lot="lot"
            :show-actions="board.canProgram"
            @place="(chosen) => emit('place', row, chosen)"
          />
        </div>
      </li>
    </ul>
  </div>
</template>
