<script setup lang="ts">
defineProps<{ status: string; until?: string | null }>();
const { t } = useI18n();
</script>

<template>
  <UBadge
    :color="status === 'met' ? 'success' : status === 'expiring' || status === 'due' ? 'warning' : 'neutral'"
    variant="subtle"
  >
    {{ t(`huvela.learning.compliance_view.${status}`) }}<template v-if="until">
      · {{ until }}
    </template>
  </UBadge>
</template>
