<script setup lang="ts">
import { CommentQueue } from '../../../../../areas/climate';

definePageMeta({
  layout: 'shell',
  section: 'talent',
  breadcrumb: [{ labelKey: 'huvela.climate.nav.surveys', to: '/huvela/climate/surveys' }, { labelKey: 'huvela.climate.breadcrumbs.round' }, { labelKey: 'huvela.climate.breadcrumbs.comments' }],
  permission: 'huvela.climate_comments.review',
});

const route = useRoute();
</script>

<template>
  <ImansPage
    id="huvela-climate-rounds-id-comments"
    width="full"
  >
    <CommentQueue :round-id="String(route.params.id)" />
  </ImansPage>
</template>
