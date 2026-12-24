<script setup lang="ts">
/**
 * The collective goals of one cycle (and one unit, when given) as cards grouped by owner: the
 * Organization first, then each unit by name. On a phone the groups stack, one card per row.
 */
import { computed } from 'vue';
import { HuvelaRegion } from '../../../kernel/screens';
import GoalCard from './GoalCard.vue';
import { groupByOwner } from './model';
import { useCollectiveGoals } from './queries';

const props = withDefaults(defineProps<{ cycleId: string; unitId?: string | null }>(), { unitId: null });

const { t } = useI18n();
const goals = useCollectiveGoals(() => ({ cycleId: props.cycleId, unitId: props.unitId }));
const groups = computed(() => groupByOwner(goals.data ?? []));
const groupTitle = (group: { kind: string; label: string | null }) => (group.kind === 'organization' ? t('huvela.goals.plans.owner.organization') : group.label ?? t('huvela.goals.plans.owner.hidden'));
</script>

<template>
  <HuvelaRegion
    :query="goals"
    :empty="{ icon: 'i-lucide-target', title: t('huvela.goals.plans.collective.empty.title'), description: t('huvela.goals.plans.collective.empty.description') }"
  >
    <template #default>
      <div class="flex flex-col gap-8">
        <section
          v-for="group in groups"
          :key="group.key"
          class="flex flex-col gap-3"
        >
          <ImansSectionHeader
            :title="groupTitle(group)"
            :level="2"
          />
          <ul class="grid grid-cols-1 gap-2 @3xl:grid-cols-2">
            <li
              v-for="card in group.cards"
              :key="card.id"
            >
              <GoalCard
                :goal="card"
                :show-owner="false"
              />
            </li>
          </ul>
        </section>
      </div>
    </template>
  </HuvelaRegion>
</template>
