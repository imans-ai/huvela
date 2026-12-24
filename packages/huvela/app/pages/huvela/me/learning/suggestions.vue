<script setup lang="ts">
import { SuggestionsScreen } from '../../../../areas/learning';

definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.learning.nav.my_learning', to: '/huvela/me/learning' }, { labelKey: 'huvela.learningPaths.suggestions' }],
  permission: 'huvela.learning.my_records',
});
</script>

<template>
  <ImansPage
    id="huvela-learning-suggestions"
    width="full"
  >
    <SuggestionsScreen />
  </ImansPage>
</template>
