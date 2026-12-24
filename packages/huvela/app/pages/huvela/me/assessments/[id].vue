<script setup lang="ts">
/**
 * One Application: answering, then my result and its shares (`/huvela/me/assessments/[id]`).
 */
import { computed } from 'vue';
import { ApplicationScreen } from '../../../../areas/assessments';

definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.me', to: '/huvela/me' }, { labelKey: 'huvela.assessments.nav.my_assessments', to: '/huvela/me/assessments' }, { labelKey: 'huvela.assessments.breadcrumbs.result' }],
  permission: 'huvela.assessments.use',
});

const route = useRoute();
const applicationId = computed(() => String(route.params.id ?? ''));
</script>

<template>
  <ImansPage
    id="huvela-me-assessments-id"
    width="medium"
  >
    <ApplicationScreen
      :key="applicationId"
      :application-id="applicationId"
    />
  </ImansPage>
</template>
