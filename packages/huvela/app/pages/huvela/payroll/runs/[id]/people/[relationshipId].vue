<script setup lang="ts">
/**
 * One person in a run (`/huvela/payroll/runs/[id]/people/[relationshipId]`): facts sent, lines,
 * entries and the previous period's lines. Not found outside the viewer's access.
 */
import { RunPersonPanel } from '../../../../../../areas/payroll';

definePageMeta({
  layout: 'shell',
  section: 'administration',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.administration' }, { labelKey: 'huvela.payroll.nav.runs', to: '/huvela/payroll' }, { labelKey: 'huvela.payroll.nav.run_person' }],
  permission: 'huvela.payroll.view',
});

const route = useRoute();
</script>

<template>
  <ImansPage
    id="huvela-payroll-run-person"
    width="medium"
  >
    <RunPersonPanel
      :run-id="String(route.params.id)"
      :relationship-id="String(route.params.relationshipId)"
    />
  </ImansPage>
</template>
