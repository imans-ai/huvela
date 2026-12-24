<script setup lang="ts">
import type { BulletinView } from './types';

defineProps<{ bulletins: readonly BulletinView[] }>();
const { t, locale } = useI18n();
const edition = (bulletin: BulletinView) => bulletin.texts[locale.value] ?? bulletin.texts['pt-br'] ?? Object.values(bulletin.texts).find(Boolean) ?? '';
</script>

<template>
  <UAlert
    v-for="bulletin in bulletins"
    :key="`${bulletin.surface}:${bulletin.key ?? ''}`"
    :color="bulletin.kind === 'disruption' ? 'warning' : 'info'"
    :icon="bulletin.kind === 'disruption' ? 'i-lucide-triangle-alert' : 'i-lucide-info'"
    :title="t(`huvela.services.team.bulletin.${bulletin.kind}`)"
    :description="edition(bulletin)"
  />
</template>
