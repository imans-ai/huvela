<script setup lang="ts">
/**
 * A Task in the Inbox's reading pane: the Task panel itself, with its evidence and its completion.
 * Completing goes through the Task's own command; `acted` tells the Inbox to move on and read its
 * list again.
 */
import type { InboxItem } from '../inbox';
import { HuvelaRegion } from '../screens';
import TaskPanel from './TaskPanel.vue';
import { useTask } from './queries';

const props = defineProps<{ item: InboxItem }>();
const emit = defineEmits<{ acted: [] }>();

const { t } = useI18n();
const task = useTask(() => props.item.sourceId);
</script>

<template>
  <HuvelaRegion
    :query="task"
    :not-found="{ icon: 'i-lucide-list-x', title: t('huvela.tasks.panel.not_found.title'), description: t('huvela.tasks.panel.not_found.description') }"
  >
    <template #default="{ data }">
      <TaskPanel
        :task="data"
        @changed="emit('acted')"
      />
    </template>
  </HuvelaRegion>
</template>
