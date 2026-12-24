<script setup lang="ts">
/**
 * Positions (`/huvela/org/positions`, ADR 0017): the Positions as of a date as seat cards grouped
 * by unit (or a table), each one's detail, holdings and history, with the create and edit forms,
 * once position management is on; until then the page explains how to switch it on. The body is the
 * `positions` group's `PositionsScreen`; its copy is in `org-positions.json`.
 */
import { PositionsScreen } from '../../../areas/org';

definePageMeta({
  layout: 'shell',
  section: 'people',
  breadcrumb: [{ labelKey: 'huvela.org.nav.structure' }, { labelKey: 'huvela.org.nav.positions' }],
  permission: 'huvela.org.view',
});
</script>

<template>
  <ImansPage
    id="huvela-org-positions"
    width="full"
  >
    <PositionsScreen />
  </ImansPage>
</template>
