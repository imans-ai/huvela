<script setup lang="ts">
/**
 * Which scope an expected level came from (organisation, leadership, a Job...), as a badge: the
 * Job page, the standing and a review show it so nobody wonders why a level is expected.
 */
import { computed } from 'vue';
import type { Scope } from './model';

const props = defineProps<{ scope: Pick<Scope, 'kind' | 'label'> }>();
const { t } = useI18n();

const label = computed(() => {
  const kind = t(`huvela.competencies.scopes.${props.scope.kind}`);
  return props.scope.label ? `${kind}: ${props.scope.label}` : kind;
});
</script>

<template>
  <UBadge
    :label="label"
    color="neutral"
    variant="subtle"
    icon="i-lucide-target"
  />
</template>
