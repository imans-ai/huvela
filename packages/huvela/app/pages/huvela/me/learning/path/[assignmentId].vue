<script setup lang="ts">
import { PathProgressScreen } from '../../../../../areas/learning';

definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.learning.nav.my_learning', to: '/huvela/me/learning' }, { labelKey: 'huvela.learningPaths.path' }],
  permission: 'huvela.learning.my_records',
});
const route = useRoute();
</script>

<template>
  <ImansPage
    id="huvela-learning-path-progress"
    width="medium"
  >
    <PathProgressScreen :assignment-id="String(route.params.assignmentId)" />
  </ImansPage>
</template>
