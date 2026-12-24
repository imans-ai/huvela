<script setup lang="ts">
/**
 * One competency with its versions (`/huvela/competencies/[id]`): Behaviours, levels and anchors, the
 * next version or retirement with `huvela.competencies.manage`. The body is `CompetencyScreen`.
 */
import { CompetencyScreen } from '../../../areas/competencies';

definePageMeta({
  layout: 'shell',
  section: 'talent',
  breadcrumb: [{ labelKey: 'huvela.competencies.nav.library', to: '/huvela/competencies' }, { labelKey: 'huvela.competencies.breadcrumbs.competency', dynamic: true }],
  permission: 'huvela.competencies.view',
});

const route = useRoute();
</script>

<template>
  <ImansPage
    id="huvela-competencies-id"
    width="wide"
  >
    <CompetencyScreen
      :competency-id="String(route.params.id)"
    />
  </ImansPage>
</template>
