<script setup lang="ts">
/**
 * Cost Centres (`/huvela/org/cost-centres`): the list with its create and edit form. The body is
 * the `structure` group's `CostCentresScreen`; its copy is in `org-structure.json`.
 */
import { CostCentresScreen } from '../../../areas/org';

definePageMeta({
  layout: 'shell',
  section: 'people',
  breadcrumb: [{ labelKey: 'huvela.org.nav.structure' }, { labelKey: 'huvela.org.nav.cost_centres' }],
  permission: 'huvela.org.view',
});
</script>

<template>
  <ImansPage
    id="huvela-org-cost-centres"
    width="full"
  >
    <CostCentresScreen />
  </ImansPage>
</template>
