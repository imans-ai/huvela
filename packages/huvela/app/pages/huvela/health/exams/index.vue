<script setup lang="ts">
import { ExamWorklist, useExamWorklist } from '../../../../areas/occupational-health';

definePageMeta({
  layout: 'shell',
  section: 'administration',
  breadcrumb: [{ labelKey: 'huvela.occupational_health.nav.exams' }],
  permission: 'huvela.occupational_health.view',
});

const worklist = useExamWorklist();
</script>

<template>
  <ImansPage
    id="huvela-health-exams"
    width="full"
  >
    <ExamWorklist :worklist="worklist" />
    <template #footer>
      <ImansListFooter
        v-if="worklist.query.data?.total"
        v-model:page="worklist.list.page.value"
        v-model:page-size="worklist.list.pageSize.value"
        :total="worklist.query.data.total"
        :page-sizes="worklist.list.pageSizes"
      />
    </template>
  </ImansPage>
</template>
