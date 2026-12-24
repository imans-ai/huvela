<script setup lang="ts">
/**
 * A calibration participant's view (`/huvela/team/calibration/[sessionId]`).
 */
import { CalibrationBoard } from '../../../../areas/performance';

definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.team', to: '/huvela/team' }, { labelKey: 'huvela.performance.nav.team_performance', to: '/huvela/team/performance' }, { labelKey: 'huvela.performance.breadcrumbs.calibration_session' }],
  permission: 'huvela.team.use',
});

const route = useRoute();
</script>

<template>
  <ImansPage
    id="huvela-team-calibration-sessionId"
    width="full"
  >
    <CalibrationBoard :session-id="String(route.params.sessionId)" />
  </ImansPage>
</template>
