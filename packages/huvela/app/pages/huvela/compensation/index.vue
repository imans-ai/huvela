<script setup lang="ts">
/**
 * Compensation overview (`/huvela/compensation`): what job architecture and pay guidance is set up.
 * The body is the `structures` group's `CompensationOverview`.
 */
import { CompensationOverview } from '../../../areas/compensation';

definePageMeta({
  layout: 'shell',
  section: 'compensation',
  breadcrumb: [{ labelKey: 'huvela.compensation.nav.overview' }],
  permission: 'huvela.compensation.view',
});
</script>

<template>
  <ImansPage
    id="huvela-compensation"
    width="full"
  >
    <CompensationOverview />
  </ImansPage>
</template>
