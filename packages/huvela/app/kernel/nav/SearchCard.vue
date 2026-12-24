<script setup lang="ts">
/**
 * Home's search card: the box that opens the search page.
 */
import SearchBox from './SearchBox.vue';

const { t } = useI18n();
</script>

<template>
  <UCard>
    <ImansSectionHeader
      :title="t('huvela.nav.search.title')"
      :description="t('huvela.nav.search.description')"
    />
    <SearchBox />
  </UCard>
</template>
