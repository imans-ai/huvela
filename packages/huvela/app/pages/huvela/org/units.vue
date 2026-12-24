<script setup lang="ts">
/**
 * Organisational Units (`/huvela/org/units`, ADR 0016): the unit tree as of a date beside each
 * unit's detail and history, with the create and edit forms. The body is the `structure` group's
 * `UnitsScreen`; its copy is in `org-structure.json`.
 */
import { UnitsScreen } from '../../../areas/org';

definePageMeta({
  layout: 'shell',
  section: 'people',
  breadcrumb: [{ labelKey: 'huvela.org.nav.structure' }, { labelKey: 'huvela.org.nav.units' }],
  permission: 'huvela.org.view',
});
</script>

<template>
  <ImansPage
    id="huvela-org-units"
    width="full"
  >
    <UnitsScreen />
  </ImansPage>
</template>
