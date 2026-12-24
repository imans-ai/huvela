<script setup lang="ts">
/**
 * The Movement form's effective date: an `AsOfScrubber` whose ticks are the days the relationship's
 * facts already change (any fact group's Timeline period starting), so the author sees what sits
 * before and after the date chosen. Below it, in words: what changes on the date, the last change
 * before it and the next one after it.
 *
 * The ticks come from the career history the author may read (HR's view or the manager's view of
 * a report), so they never show more than that view. On a phone the scrubber is the date picker
 * with its "Today" button. Choosing a date only fills the form: the Movement is validated, saved
 * and sent by the form's commands.
 */
import { computed } from 'vue';
import { useTimeFormat } from '../../../../kernel/time';
import { AsOfScrubber, addDays, tickRange, useAsOfScrubberCopy } from '../../../../kernel/visual';
import { around, changeTicks } from '../history/as-of';
import { useCareerHistory } from '../history/queries';
import type { HistorySource } from '../history/types';

const props = defineProps<{
  relationshipId: string;
  /** Where the author reads the relationship's history from. */
  source: HistorySource;
  /** The reader's date. */
  today: string;
}>();

const model = defineModel<string>({ required: true });

const { t, locale } = useI18n();
const format = useTimeFormat();
const KEY = 'huvela.people.movements_engine.form.date';
const scrubberCopy = useAsOfScrubberCopy();
const copy = computed(() => ({ ...scrubberCopy.value, label: t('huvela.people.movements_engine.fields.effective_date') }));

const history = useCareerHistory(() => props.source);
const chapter = computed(() => history.data?.chapters.find(item => item.relationshipId === props.relationshipId) ?? null);
const ticks = computed(() => (chapter.value ? changeTicks(chapter.value, t) : []));
const range = computed(() => {
  const limits = tickRange(ticks.value, props.today);
  return { min: chapter.value?.start ?? addDays(props.today, -3650), max: limits.max };
});
const near = computed(() => around(ticks.value, model.value));
</script>

<template>
  <div class="flex flex-col gap-2">
    <AsOfScrubber
      v-model="model"
      :ticks="ticks"
      :min="range.min"
      :max="range.max"
      :today="today"
      :copy="copy"
      :locale="locale"
    />
    <ul
      class="flex flex-col gap-1 text-sm"
      aria-live="polite"
    >
      <li
        v-if="near.on"
        class="flex items-start gap-2 text-default"
      >
        <UIcon
          name="i-lucide-circle-dot"
          class="mt-0.5 size-4 shrink-0"
          aria-hidden="true"
        />
        {{ t(`${KEY}.on`, { label: near.on.label }) }}
      </li>
      <li class="flex items-start gap-2 text-muted">
        <UIcon
          name="i-lucide-arrow-left-to-line"
          class="mt-0.5 size-4 shrink-0"
          aria-hidden="true"
        />
        {{ near.before ? t(`${KEY}.before`, { label: near.before.label, date: format.date(near.before.date) }) : t(`${KEY}.none_before`) }}
      </li>
      <li class="flex items-start gap-2 text-muted">
        <UIcon
          name="i-lucide-arrow-right-to-line"
          class="mt-0.5 size-4 shrink-0"
          aria-hidden="true"
        />
        {{ near.after ? t(`${KEY}.after`, { label: near.after.label, date: format.date(near.after.date) }) : t(`${KEY}.none_after`) }}
      </li>
    </ul>
    <p class="text-sm text-muted">
      {{ t('huvela.people.movements_engine.form.effective_date_help') }}
    </p>
  </div>
</template>
