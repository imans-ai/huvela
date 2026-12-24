<script setup lang="ts">
import { ScorecardForm } from '../../../../../areas/recruiting';

definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.recruiting.nav.my_interviews', to: '/huvela/me/interviews' }, { labelKey: 'huvela.recruiting.evaluation.scorecards' }],
  permission: 'huvela.recruiting.participate',
});

const route = useRoute();
</script>

<template>
  <ImansPage
    id="huvela-recruiting-scorecard"
    width="medium"
  >
    <ScorecardForm :id="String(route.params.id)" />
  </ImansPage>
</template>
