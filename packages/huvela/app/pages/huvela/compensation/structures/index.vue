<script setup lang="ts">
/**
 * Pay Structures (`/huvela/compensation/structures`). The body is the `structures` group's
 * `StructuresScreen`.
 */
import { StructuresScreen } from '../../../../areas/compensation';

definePageMeta({
  layout: 'shell',
  section: 'compensation',
  breadcrumb: [{ labelKey: 'huvela.compensation.nav.overview', to: '/huvela/compensation' }, { labelKey: 'huvela.compensation.nav.structures' }],
  permission: 'huvela.compensation.view',
});
</script>

<template>
  <ImansPage
    id="huvela-compensation-structures"
    width="full"
  >
    <StructuresScreen />
  </ImansPage>
</template>
