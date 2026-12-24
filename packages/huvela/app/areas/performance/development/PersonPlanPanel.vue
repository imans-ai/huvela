<script setup lang="ts">
/**
 * One Person's Development Plans, read for the viewer (`planFor`) with every region state: used by
 * the Person Record tab "Development" and My team › Growth. A viewer with no rule over the Person's
 * plans gets the not-found state.
 *
 * @example
 * <PersonPlanPanel :person-id="personId" />
 */
import { HuvelaRegion } from '../../../kernel/screens';
import DevelopmentPlan from './DevelopmentPlan.vue';
import { usePlanFor } from './queries';

const props = defineProps<{ personId: string }>();
const emit = defineEmits<{ changed: [] }>();

const { t } = useI18n();
const plans = usePlanFor(() => props.personId);

async function onChanged(): Promise<void> {
  await plans.refresh();
  emit('changed');
}
</script>

<template>
  <HuvelaRegion
    :query="plans"
    :not-found="{ icon: 'i-lucide-trending-up', title: t('huvela.performance.development.not_found.title'), description: t('huvela.performance.development.not_found.description') }"
  >
    <template #default="{ data }">
      <DevelopmentPlan
        :plans="data"
        @changed="onChanged"
      />
    </template>
  </HuvelaRegion>
</template>
