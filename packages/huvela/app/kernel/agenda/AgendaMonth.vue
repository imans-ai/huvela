<script setup lang="ts">
/**
 * The month view of the DP calendar: a grid of weeks from Monday on a tablet or larger, each day with
 * the items due on it as short labels with the icon and colour of their timing; on a phone, the days that have items as a
 * list. Choosing an item asks the page to show it in the list.
 */
import { computed } from 'vue';
import { useTimeFormat } from '../time';
import { type AgendaItemView, itemTitle, monthGrid, timingBadge } from './types';

const props = defineProps<{ month: string; items: readonly AgendaItemView[] }>();
const emit = defineEmits<{ open: [item: AgendaItemView] }>();

const { t } = useI18n();
const format = useTimeFormat();
const weeks = computed(() => monthGrid(props.month, props.items));
const days = computed(() => weeks.value.flat().filter(cell => cell.date !== null && cell.items.length > 0));
const weekdays = [1, 2, 3, 4, 5, 6, 7];
/** The timing badge of an item: its icon is the pattern that carries the timing beside the colour. */
const badgeOf = (item: AgendaItemView) => timingBadge(item.timing, item.mark ? 'mark' : 'owner');
const label = (item: AgendaItemView) => `${itemTitle(item, t)} · ${t(`huvela.agenda.timing.${badgeOf(item).key}`)}`;
</script>

<template>
  <div>
    <table class="hidden w-full table-fixed border-collapse @3xl:table">
      <caption class="sr-only">
        {{ t('huvela.agenda.month.caption') }}
      </caption>
      <thead>
        <tr>
          <th
            v-for="weekday in weekdays"
            :key="weekday"
            scope="col"
            class="p-2 text-left text-sm font-medium text-muted"
          >
            {{ t(`huvela.agenda.weekdays.${weekday}`) }}
          </th>
        </tr>
      </thead>
      <tbody>
        <tr
          v-for="(week, index) in weeks"
          :key="index"
        >
          <td
            v-for="(cell, position) in week"
            :key="position"
            class="h-24 border border-default p-1 align-top"
          >
            <template v-if="cell.date">
              <span class="text-xs text-muted">{{ Number(cell.date.slice(8)) }}</span>
              <ul class="flex flex-col gap-1">
                <li
                  v-for="item in cell.items"
                  :key="item.id"
                >
                  <UButton
                    :label="itemTitle(item, t)"
                    :title="label(item)"
                    :color="badgeOf(item).color"
                    :icon="badgeOf(item).icon"
                    variant="soft"
                    block
                    class="justify-start truncate"
                    @click="emit('open', item)"
                  />
                </li>
              </ul>
            </template>
          </td>
        </tr>
      </tbody>
    </table>
    <ul class="flex flex-col divide-y divide-default @3xl:hidden">
      <li
        v-for="cell in days"
        :key="cell.date ?? ''"
        class="flex flex-col gap-2 py-3"
      >
        <span class="font-medium text-highlighted">{{ format.date(cell.date ?? '') }}</span>
        <UButton
          v-for="item in cell.items"
          :key="item.id"
          :label="itemTitle(item, t)"
          :title="label(item)"
          :color="badgeOf(item).color"
          :icon="badgeOf(item).icon"
          variant="soft"
          block
          class="min-h-16 justify-start"
          @click="emit('open', item)"
        />
      </li>
    </ul>
  </div>
</template>
