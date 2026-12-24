<script setup lang="ts">
/**
 * The facilitator's board of one Calibration Session
 * (`/huvela/performance/calibration/[sessionId]`).
 */
import { CalibrationBoard } from '../../../../areas/performance';

definePageMeta({
  layout: 'shell',
  section: 'talent',
  breadcrumb: [{ labelKey: 'huvela.performance.nav.overview', to: '/huvela/performance' }, { labelKey: 'huvela.performance.nav.calibration', to: '/huvela/performance/calibration' }, { labelKey: 'huvela.performance.breadcrumbs.calibration_session' }],
  permission: 'huvela.performance.calibrate',
});

const route = useRoute();
</script>

<template>
  <ImansPage
    id="huvela-performance-calibration-sessionId"
    width="full"
  >
    <CalibrationBoard :session-id="String(route.params.sessionId)" />
  </ImansPage>
</template>
