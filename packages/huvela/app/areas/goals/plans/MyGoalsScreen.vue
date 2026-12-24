<script setup lang="ts">
/**
 * My goals (`/huvela/me/goals`): my goals by cycle, with a switcher when more than one cycle is
 * open, the collective goals I am Accountable for, the goals I contribute to or report for, and a
 * new draft in the goal form. Large cards, one column under `@3xl`, no table; the updates due first
 * (the `updates` group). Acknowledgement and
 * self-assessment are on the goal's page.
 */
import { computed, ref } from 'vue';
import { HuvelaNothingForYou, HuvelaRegion } from '../../../kernel/screens';
import { QuickUpdates } from '../updates';
import GoalCard from './GoalCard.vue';
import GoalForm from './GoalForm.vue';
import { type GoalDetail, draftableCycles } from './model';
import { useMyGoals } from './queries';

const { t } = useI18n();
const router = useRouter();
const cycleId = ref<string | null>(null);
const mine = useMyGoals(cycleId);
const formOpen = ref(false);

const ALL = 'all';
const cycleItems = computed(() => [
  { value: ALL, label: t('huvela.goals.plans.mine.all_cycles') },
  ...(mine.data?.cycles ?? []).map(cycle => ({ value: cycle.id, label: cycle.name })),
]);
const cycleChoice = computed({
  get: () => cycleId.value ?? ALL,
  set: (value: string) => {
    cycleId.value = value === ALL ? null : value;
  },
});
const canDraft = computed(() => (mine.data?.relationships.length ?? 0) > 0 && draftableCycles(mine.data?.cycles ?? []).length > 0);
const nothing = computed(() => mine.data !== undefined && mine.data.owned.length === 0 && mine.data.involved.length === 0 && !canDraft.value && cycleId.value === null);

async function onSaved(goal: GoalDetail): Promise<void> {
  await router.push(`/huvela/me/goals/${goal.id}`);
}
</script>

<template>
  <HuvelaRegion :query="mine">
    <template #default="{ data }">
      <HuvelaNothingForYou
        v-if="nothing"
        icon="i-lucide-target"
        :title="t('huvela.goals.plans.mine.nothing.title')"
        :description="t('huvela.goals.plans.mine.nothing.description')"
      />
      <div
        v-else
        class="flex flex-col gap-8"
      >
        <div class="flex flex-col gap-2 @3xl:flex-row @3xl:items-end @3xl:justify-between">
          <UFormField
            v-if="data.cycles.length > 1"
            name="cycle"
            :label="t('huvela.goals.plans.fields.cycle')"
          >
            <USelect
              v-model="cycleChoice"
              class="w-full @3xl:w-72"
              :items="cycleItems"
            />
          </UFormField>
          <UButton
            v-if="canDraft"
            :label="t('huvela.goals.plans.new')"
            icon="i-lucide-plus"
            color="primary"
            @click="formOpen = true"
          />
        </div>

        <QuickUpdates @posted="mine.refresh()" />

        <section class="flex flex-col gap-3">
          <ImansSectionHeader
            :title="t('huvela.goals.plans.mine.owned')"
            :description="t('huvela.goals.plans.mine.owned_help')"
            :level="2"
          />
          <p
            v-if="data.owned.length === 0"
            class="text-sm text-muted"
          >
            {{ canDraft ? t('huvela.goals.plans.mine.no_goals_draft') : t('huvela.goals.plans.mine.no_goals') }}
          </p>
          <ul
            v-else
            class="flex flex-col gap-2"
          >
            <li
              v-for="card in data.owned"
              :key="card.id"
            >
              <GoalCard
                :goal="card"
                link-base="/huvela/me/goals"
                :show-owner="card.owner.kind !== 'relationship'"
              />
            </li>
          </ul>
        </section>

        <section
          v-if="data.involved.length > 0"
          class="flex flex-col gap-3"
        >
          <ImansSectionHeader
            :title="t('huvela.goals.plans.mine.involved')"
            :description="t('huvela.goals.plans.mine.involved_help')"
            :level="2"
          />
          <ul class="flex flex-col gap-2">
            <li
              v-for="card in data.involved"
              :key="card.id"
            >
              <GoalCard
                :goal="card"
                link-base="/huvela/me/goals"
              />
            </li>
          </ul>
        </section>

        <GoalForm
          v-model:open="formOpen"
          :cycles="data.cycles"
          :relationships="data.relationships"
          :start="{ cycleId: cycleId ?? undefined }"
          @saved="onSaved"
        />
      </div>
    </template>
  </HuvelaRegion>
</template>
