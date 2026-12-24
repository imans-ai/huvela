<script setup lang="ts">
/**
 * One Survey in the editor (`/huvela/climate/surveys/[id]`), with its Rounds and Series.
 */
import { SurveyEditor } from '../../../../areas/climate';

definePageMeta({
  layout: 'shell',
  section: 'talent',
  breadcrumb: [{ labelKey: 'huvela.climate.nav.surveys', to: '/huvela/climate/surveys' }, { labelKey: 'huvela.climate.breadcrumbs.survey' }],
  permission: 'huvela.climate.view',
});

const route = useRoute();
const surveyId = computed(() => String(route.params.id));
</script>

<template>
  <ImansPage
    id="huvela-climate-survey"
    width="medium"
  >
    <SurveyEditor :survey-id="surveyId" />
  </ImansPage>
</template>
