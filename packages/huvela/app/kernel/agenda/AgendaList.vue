<script setup lang="ts">
/**
 * The list view of the DP calendar: what is overdue or missed first, then one group per week, each
 * item a large row (`AgendaItemRow`). The page owns the query and the forms; this emits the actions.
 */
import { computed } from 'vue';
import { useTimeFormat } from '../time';
import AgendaItemRow from './AgendaItemRow.vue';
import { type AgendaItemView, listGroups } from './types';

const props = defineProps<{ items: readonly AgendaItemView[] }>();
const emit = defineEmits<{ mark: [item: AgendaItemView]; unmark: [item: AgendaItemView] }>();

const { t } = useI18n();
const format = useTimeFormat();
const groups = computed(() => listGroups(props.items));
</script>

<template>
  <div class="flex flex-col gap-6">
    <section
      v-for="group in groups"
      :key="group.key"
      class="flex flex-col"
    >
      <h2 class="font-heading text-lg font-medium text-highlighted">
        {{ group.week ? t('huvela.agenda.list.week', { date: format.date(group.week) }) : t('huvela.agenda.list.late') }}
      </h2>
      <ul class="flex flex-col divide-y divide-default">
        <li
          v-for="item in group.items"
          :key="item.id"
        >
          <AgendaItemRow
            :item="item"
            @mark="emit('mark', $event)"
            @unmark="emit('unmark', $event)"
          />
        </li>
      </ul>
    </section>
  </div>
</template>
