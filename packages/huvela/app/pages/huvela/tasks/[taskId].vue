<script setup lang="ts">
/**
 * A Task (ADR 0007): what is asked, by when, the evidence it requires and its completion, with the
 * Checklist it belongs to below. Reached from the Inbox, the notices and an area's pages; to someone
 * the Checklist does not concern, it does not exist. Phone first.
 */
import { HuvelaRegion } from '../../../kernel/screens';
import { TaskChecklist, TaskPanel, useTask } from '../../../kernel/tasks';

definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.nav.items.home', to: '/huvela' }, { labelKey: 'huvela.tasks.panel.crumb' }],
  permission: 'huvela.tasks.use',
});

const { t } = useI18n();
const route = useRoute();
const task = useTask(() => String(route.params.taskId));
</script>

<template>
  <ImansPage
    id="huvela-task"
    width="narrow"
  >
    <HuvelaRegion
      :query="task"
      :not-found="{ icon: 'i-lucide-list-x', title: t('huvela.tasks.panel.not_found.title'), description: t('huvela.tasks.panel.not_found.description'), actionLabel: t('huvela.tasks.panel.not_found.back'), actionTo: '/huvela' }"
    >
      <template #default="{ data }">
        <div class="flex flex-col gap-6">
          <TaskPanel
            :task="data"
            @changed="task.refresh()"
          />
          <TaskChecklist
            :checklist="data.checklist"
            :current-task-id="data.id"
          />
        </div>
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
