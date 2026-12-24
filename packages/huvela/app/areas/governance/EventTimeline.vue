<script setup lang="ts">
/**
 * The timeline view of a log: the events of the page the table shows, as a vertical line grouped by
 * the day they happened in the viewer's zone, newest first. Each event is a button that opens it,
 * as a row of the table does, so the two views carry the same facts and the same path. One column
 * at every width, so it is also the phone's view.
 */
import { computed } from 'vue';
import { useTimeFormat } from '../../kernel/time';
import { type TimelineEntry, groupByDay } from './timeline';

const props = defineProps<{ entries: readonly TimelineEntry[]; label: string }>();
const emit = defineEmits<{ open: [id: string] }>();

const { t, locale, localeProperties } = useI18n();
const format = useTimeFormat();
const days = computed(() => groupByDay(props.entries, entry => entry.at));
const clock = computed(() => new Intl.DateTimeFormat(localeProperties.value.language ?? locale.value, { timeStyle: 'short' }));
const timeOf = (at: string) => clock.value.format(Date.parse(at));
</script>

<template>
  <div
    role="region"
    :aria-label="label"
    class="flex flex-col gap-6"
  >
    <section
      v-for="group in days"
      :key="group.day"
      :aria-label="format.date(group.day, { dateStyle: 'full' })"
      class="flex flex-col gap-2"
    >
      <h2 class="text-sm font-medium text-highlighted">
        <time :datetime="group.day">{{ format.date(group.day, { dateStyle: 'full' }) }}</time>
        <span class="ms-2 font-normal text-muted">{{ t('huvela.governance.timeline.count', { count: group.items.length }, group.items.length) }}</span>
      </h2>
      <ol class="flex flex-col border-s border-default ms-2">
        <li
          v-for="entry in group.items"
          :key="entry.id"
          class="relative ps-6"
        >
          <span
            aria-hidden="true"
            class="absolute -start-3 top-3 flex size-6 items-center justify-center rounded-full border border-default bg-default"
          >
            <UIcon
              :name="entry.icon"
              class="size-3.5 text-muted"
            />
          </span>
          <button
            type="button"
            class="flex min-h-16 w-full flex-col gap-1 rounded-md px-2 py-2 text-start hover:bg-elevated focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary motion-safe:transition-colors"
            :aria-label="entry.openLabel"
            @click="emit('open', entry.id)"
          >
            <span class="flex flex-wrap items-baseline gap-x-2">
              <time
                :datetime="entry.at"
                class="text-sm text-muted tabular-nums"
              >{{ timeOf(entry.at) }}</time>
              <span class="font-medium text-highlighted break-words">{{ entry.title }}</span>
            </span>
            <span
              v-for="(line, index) in entry.lines"
              :key="index"
              class="text-sm text-muted break-words"
            >{{ line }}</span>
          </button>
        </li>
      </ol>
    </section>
  </div>
</template>
