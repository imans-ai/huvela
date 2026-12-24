<script setup lang="ts">
/**
 * A Checklist (ADR 0007): its Tasks with their owners, due days and states, each opening its Task
 * page. Readable by the owners of its Tasks and by whoever's population reaches its Person.
 */
import { HuvelaRegion } from '../../../../kernel/screens';
import { TaskChecklist, useChecklist } from '../../../../kernel/tasks';

definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.nav.items.home', to: '/huvela' }, { labelKey: 'huvela.tasks.checklist.crumb' }],
  permission: 'huvela.tasks.use',
});

const { t } = useI18n();
const route = useRoute();
const list = useChecklist(() => String(route.params.listId));
</script>

<template>
  <ImansPage
    id="huvela-checklist"
    width="narrow"
  >
    <HuvelaRegion
      :query="list"
      :not-found="{ icon: 'i-lucide-list-x', title: t('huvela.tasks.checklist.not_found.title'), description: t('huvela.tasks.checklist.not_found.description'), actionLabel: t('huvela.tasks.checklist.not_found.back'), actionTo: '/huvela' }"
    >
      <template #default="{ data }">
        <TaskChecklist :checklist="data" />
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
