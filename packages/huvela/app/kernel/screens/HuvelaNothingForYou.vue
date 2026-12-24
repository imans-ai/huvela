<script setup lang="ts">
/**
 * "Nothing here for you": the viewer may open this page, but it has nothing for them (no row of the
 * section applies, a manager with no reports today). Not an error and not "no access". It stands
 * in for session-specific navigation until a Host can hide a section per session, so its copy
 * says why the page is empty and what would make something appear.
 */
withDefaults(defineProps<{
  title?: string;
  description?: string;
  icon?: string;
}>(), {
  title: undefined,
  description: undefined,
  icon: 'i-lucide-compass',
});

const { t } = useI18n();
</script>

<template>
  <ImansEmptyState
    :icon="icon"
    :heading-level="2"
    :title="title ?? t('huvela.nav.states.nothing_for_you.title')"
    :description="description ?? t('huvela.nav.states.nothing_for_you.description')"
  />
</template>
