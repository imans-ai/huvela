<script setup lang="ts">
/**
 * One relationship of a career history as fact lanes: status, contract terms, work setting,
 * assignment, Cost Allocation and Reporting Line over the years, each period linking to the
 * Movement that recorded it, the Movements as markers on the lanes they changed (opening the
 * Movement page), imported and corrected periods labelled, a period the viewer may not read a
 * labelled placeholder, and what lies after today shaded. Below `@3xl` it is a vertical timeline of
 * the same items. The chapter's list (`CareerHistory`) stays beneath it as the twin. Read as of a
 * day (`asOf`), what lies after that day is shaded instead.
 */
import { computed, ref } from 'vue';
import { useTimeFormat } from '../../../../kernel/time';
import { type LaneBand, LaneTimeline, addDays, fitScale, snapRange, useLaneTimelineCopy } from '../../../../kernel/visual';
import { chapterLanes } from './lanes';
import type { HistoryChapter } from './types';

const props = withDefaults(defineProps<{
  chapter: HistoryChapter;
  /** The day the record is read at: what lies after it is shaded; `null` for today. */
  asOf?: string | null;
}>(), { asOf: null });

const { t, locale } = useI18n();
const format = useTimeFormat();
const copy = useLaneTimelineCopy(() => t('huvela.people.movements_history.lanes.title'));
/** The reader's date, for where "today" falls on the axis. */
const today = new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const focused = ref<string>();

const picture = computed(() => {
  const { lanes, span } = chapterLanes(props.chapter, { t, today, locale: locale.value });
  const scale = fitScale(span);
  const range = snapRange(span, scale);
  const tomorrow = addDays(today, 1);
  const after = props.asOf ? addDays(props.asOf, 1) : null;
  const bands: LaneBand[] = [];
  if (after && props.asOf) {
    if (range.from < after && range.to > after) bands.push({ id: 'after', from: after, to: null, label: t('huvela.people.movements_history.lanes.after', { date: format.date(props.asOf) }) });
  }
  else if (props.chapter.end === null && range.to > tomorrow) {
    bands.push({ id: 'ahead', from: tomorrow, to: null, label: t('huvela.people.movements_history.lanes.ahead') });
  }
  return { lanes, scale, range, bands };
});
</script>

<template>
  <LaneTimeline
    v-model:focused="focused"
    :lanes="picture.lanes"
    :bands="picture.bands"
    :scale="picture.scale"
    :range="picture.range"
    :copy="copy"
  />
</template>
