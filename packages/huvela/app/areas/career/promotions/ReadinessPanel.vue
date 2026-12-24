<script setup lang="ts">
import { HuvelaRegion, useHuvelaQuery } from '../../../kernel/screens';

const props = defineProps<{ relationshipId: string; effectiveDate: string; reasonCode: string | null; changes: Record<string, unknown> }>();
const { t } = useI18n();
const jobId = computed(() => {
  const assignment = props.changes.assignment;
  return assignment && typeof assignment === 'object' && 'jobId' in assignment && typeof assignment.jobId === 'string' ? assignment.jobId : '';
});
const enabled = computed(() => props.reasonCode === 'promotion' && !!jobId.value && !!props.effectiveDate);
interface Finding { id: string; kind: string; label: string | null; state: string; date: string }
const query = useHuvelaQuery<Finding[]>('/api/huvela/ui/career/promotion-facts', {
  query: computed(() => enabled.value ? { relationshipId: props.relationshipId, targetJobId: jobId.value, date: props.effectiveDate } : {}),
  isEmpty: rows => rows.length === 0,
});
</script>

<template>
  <HuvelaRegion
    v-if="enabled && query.status !== 'empty'"
    :query="query"
  >
    <template #default="{ data }">
      <h3>{{ t('huvela.career_promotions.readiness') }}</h3>
      <p>{{ t('huvela.career_promotions.advisory') }}</p>
      <ul class="space-y-2">
        <li
          v-for="item in data"
          :key="item.id"
        >
          {{ item.label ?? t(`huvela.career_promotions.condition.${item.kind}`) }} — {{ t(`huvela.career_promotions.result.${item.state}`) }}
        </li>
      </ul>
    </template>
  </HuvelaRegion>
</template>
