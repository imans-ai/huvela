<script setup lang="ts">
import { HuvelaRegion, useHuvelaQuery } from '../../../kernel/screens';

const props = defineProps<{ offerId: string }>();
const { t } = useI18n();
const history = useHuvelaQuery<{ verifiedMonths: number; unverifiedMonths: number; externalVerifiedMonths?: number }>('/api/huvela/ui/benefits/continuation-history', {
  query: () => ({ offerId: props.offerId }),
});
</script>

<template>
  <HuvelaRegion :query="history">
    <template #default="{ data }">
      <p>{{ t('huvela.benefits.continuation.history', data) }}</p>
      <p v-if="data.externalVerifiedMonths">
        {{ t('huvela.benefits.operations.external_count', { count: data.externalVerifiedMonths }) }}
      </p>
    </template>
  </HuvelaRegion>
</template>
