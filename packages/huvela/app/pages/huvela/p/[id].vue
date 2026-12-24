<script setup lang="ts">
/**
 * The short route of a Publication (`/huvela/p/[id]`, for printed QR codes): it opens the
 * Publication's page.
 */
definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.intranet.nav.intranet', to: '/huvela/feed' }, { labelKey: 'huvela.intranet.breadcrumbs.publication' }],
  permission: 'huvela.intranet.view',
});

const { t } = useI18n();
const route = useRoute();
await navigateTo(`/huvela/feed/${encodeURIComponent(String(route.params.id))}`, { replace: true });
</script>

<template>
  <ImansPage
    id="huvela-p-id"
    width="medium"
  >
    <p class="text-sm text-muted">
      {{ t('huvela.intranet.publications.reader.opening') }}
    </p>
  </ImansPage>
</template>
