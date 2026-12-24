<script setup lang="ts">
/**
 * A draft of a Pay Structure (`/huvela/compensation/structures/[id]/drafts/[draftId]`). The body is
 * the `structures` group's `DraftScreen`.
 */
import { DraftScreen } from '../../../../../../areas/compensation';

definePageMeta({
  layout: 'shell',
  section: 'compensation',
  breadcrumb: [{ labelKey: 'huvela.compensation.nav.overview', to: '/huvela/compensation' }, { labelKey: 'huvela.compensation.nav.structures', to: '/huvela/compensation/structures' }, { labelKey: 'huvela.compensation.breadcrumbs.draft' }],
  permission: 'huvela.compensation.view',
});

const route = useRoute();
const structureId = computed(() => String(route.params.id));
const draftId = computed(() => String(route.params.draftId));
</script>

<template>
  <ImansPage
    id="huvela-compensation-structure-draft"
    width="full"
  >
    <DraftScreen
      :structure-id="structureId"
      :draft-id="draftId"
    />
  </ImansPage>
</template>
