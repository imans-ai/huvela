<script setup lang="ts">
/**
 * One Pay Structure with its versions and drafts (`/huvela/compensation/structures/[id]`). The body
 * is the `structures` group's `StructureScreen`.
 */
import { StructureScreen } from '../../../../../areas/compensation';

definePageMeta({
  layout: 'shell',
  section: 'compensation',
  breadcrumb: [{ labelKey: 'huvela.compensation.nav.overview', to: '/huvela/compensation' }, { labelKey: 'huvela.compensation.nav.structures', to: '/huvela/compensation/structures' }, { labelKey: 'huvela.compensation.breadcrumbs.structure' }],
  permission: 'huvela.compensation.view',
});

const route = useRoute();
const structureId = computed(() => String(route.params.id));
</script>

<template>
  <ImansPage
    id="huvela-compensation-structure"
    width="full"
  >
    <StructureScreen
      :structure-id="structureId"
    />
  </ImansPage>
</template>
