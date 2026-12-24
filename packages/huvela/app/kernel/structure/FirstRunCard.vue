<script setup lang="ts">
/**
 * Home's first-run card: shown to whoever may set up the structure, until the first Legal Entity
 * exists. It opens the first-run screen.
 */
withDefaults(defineProps<{ data?: unknown }>(), { data: undefined });

const { t } = useI18n();
</script>

<template>
  <UCard>
    <ImansSectionHeader
      :title="t('huvela.structure.home.first_run.title')"
      :description="t('huvela.structure.home.first_run.description')"
    />
    <UButton
      :label="t('huvela.structure.home.first_run.action')"
      to="/huvela/settings/structure/first-run"
      icon="i-lucide-building-2"
      color="primary"
    />
  </UCard>
</template>
