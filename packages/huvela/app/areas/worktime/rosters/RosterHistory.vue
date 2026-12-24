<script setup lang="ts">
/**
 * The Roster Versions of a roster in a slideover, read when it opens (`RosterHistoryList`).
 */
import RosterHistoryList from './RosterHistoryList.vue';
import type { RosterMemberRow } from './types';

defineProps<{ rosterId: string; rows: RosterMemberRow[] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
</script>

<template>
  <USlideover
    v-model:open="open"
    :title="t('huvela.worktime.rosters.history.title')"
  >
    <template #body>
      <RosterHistoryList
        v-if="open"
        :roster-id="rosterId"
        :rows="rows"
      />
    </template>
  </USlideover>
</template>
