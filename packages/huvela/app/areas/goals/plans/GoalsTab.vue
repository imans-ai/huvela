<script setup lang="ts">
/**
 * The Goals tab of the Person Record: the goals of the Person's relationships the viewer sees, as
 * cards by cycle, each opening the shared detail. Listed by the server rule `goals.person_goals`
 * for the Person themself and for whoever sees one of their goals. Props as every Record tab.
 */
import { computed } from 'vue';
import { HuvelaRegion } from '../../../kernel/screens';
import type { PersonRecord } from '../../people';
import GoalCard from './GoalCard.vue';
import type { GoalCard as GoalCardView } from './model';
import { usePersonGoals } from './queries';

const props = defineProps<{ record: PersonRecord }>();
defineEmits<{ changed: [] }>();

const { t } = useI18n();
const personId = computed(() => props.record.person.id);
const goals = usePersonGoals(personId);
const byCycle = computed(() => {
  const groups = new Map<string, { id: string; name: string; cards: GoalCardView[] }>();
  for (const card of goals.data ?? []) {
    const group = groups.get(card.cycle.id) ?? { id: card.cycle.id, name: card.cycle.name, cards: [] };
    group.cards.push(card);
    groups.set(card.cycle.id, group);
  }
  return [...groups.values()];
});
const linkBase = computed(() => (props.record.self ? '/huvela/me/goals' : '/huvela/goals'));
</script>

<template>
  <HuvelaRegion
    :query="goals"
    :empty="{ icon: 'i-lucide-target', title: t('huvela.goals.plans.tab.empty.title'), description: t('huvela.goals.plans.tab.empty.description') }"
  >
    <template #default>
      <div class="flex flex-col gap-6">
        <section
          v-for="group in byCycle"
          :key="group.id"
          class="flex flex-col gap-3"
        >
          <ImansSectionHeader
            :title="group.name"
            :level="3"
          />
          <ul class="flex flex-col gap-2">
            <li
              v-for="card in group.cards"
              :key="card.id"
            >
              <GoalCard
                :goal="card"
                :link-base="linkBase"
                :show-owner="false"
              />
            </li>
          </ul>
        </section>
      </div>
    </template>
  </HuvelaRegion>
</template>
