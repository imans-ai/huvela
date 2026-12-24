<script setup lang="ts">
import { MyAlumni } from '../../../areas/journeys';

definePageMeta({
  layout: 'shell',
  section: 'me',
  breadcrumb: [{ labelKey: 'huvela.journeys.alumni.mine' }],
  permission: 'huvela.alumni.participate',
});
</script>

<template>
  <ImansPage
    id="huvela-me-alumni"
    width="full"
  >
    <MyAlumni />
  </ImansPage>
</template>
