<script setup lang="ts">
import { LearningPlayer } from '../../../../areas/learning';

definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.me', to: '/huvela/me' }, { labelKey: 'huvela.learning.nav.my_learning', to: '/huvela/me/learning' }, { labelKey: 'huvela.learning.breadcrumbs.enrolment' }],
  permission: 'huvela.learning.my_records',
});

const route = useRoute();
</script>

<template>
  <ImansPage
    id="huvela-me-learning-enrolmentId"
    width="medium"
  >
    <LearningPlayer :enrolment-id="String(route.params.enrolmentId)" />
  </ImansPage>
</template>
