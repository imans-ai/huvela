<script setup lang="ts">
/**
 * The Recorder Classification label every receipt, screen and file carries: a neutral badge for a
 * management record and for a pack without classifications ("records only"), never a claim the
 * Recorder does not hold. A formal classification shows as such only while the Recorder's claim is
 * active.
 */
import { computed } from 'vue';

const props = defineProps<{
  classification: { readonly labelKey: string; readonly formal: boolean } | null;
}>();

const { t } = useI18n();

const label = computed(() => (props.classification ? t(props.classification.labelKey) : t('huvela.timeclock.recorders.records_only')));
</script>

<template>
  <UBadge
    :label="label"
    :color="classification?.formal ? 'primary' : 'neutral'"
    variant="subtle"
    :icon="classification?.formal ? 'i-lucide-shield-check' : 'i-lucide-clipboard-list'"
  />
</template>
