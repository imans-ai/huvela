<script setup lang="ts">
import { SuggestionForm } from '../../../../areas/climate';

definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.me', to: '/huvela/me' }, { labelKey: 'huvela.climate.nav.my_listening', to: '/huvela/me/listening' }, { labelKey: 'huvela.climate.breadcrumbs.suggest' }],
  permission: 'huvela.self.use',
});
</script>

<template>
  <ImansPage
    id="huvela-me-listening-suggest"
    width="medium"
  >
    <SuggestionForm />
  </ImansPage>
</template>
