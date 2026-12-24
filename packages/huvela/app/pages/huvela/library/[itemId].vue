<script setup lang="ts">
import { LibraryItemView } from '../../../areas/intranet';

definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.intranet.nav.intranet', to: '/huvela/feed' }, { labelKey: 'huvela.intranet.breadcrumbs.library', to: '/huvela/library' }, { labelKey: 'huvela.intranet.breadcrumbs.library_item' }],
  permission: 'huvela.intranet.view',
});
const route = useRoute();
</script>

<template>
  <ImansPage
    id="huvela-library-item"
    width="medium"
  >
    <LibraryItemView :id="String(route.params.itemId)" />
  </ImansPage>
</template>
