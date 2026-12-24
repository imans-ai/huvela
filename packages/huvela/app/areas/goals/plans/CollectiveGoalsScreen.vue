<script setup lang="ts">
/**
 * Company and unit goals of a cycle (`/huvela/goals`): the Organization's goals, then each unit's,
 * as cards grouped by owner, for the cycle in `?cycle=` (the latest open one by default) and, when
 * chosen, one unit (`?unit=`). Restricted unit goals appear only to those the visibility rule lets
 * see them; the server decides. A Goals Steward drafts a collective goal here. The tree and the map
 * are pages of their own (`alignment`).
 */
import { computed, ref } from 'vue';
import { UnitPicker } from '../../org';
import { HuvelaRegion } from '../../../kernel/screens';
import { defaultCycle, useGoalCycles } from '../cycles';
import CollectiveGoalList from './CollectiveGoalList.vue';
import GoalForm from './GoalForm.vue';
import type { GoalDetail } from './model';

const { t } = useI18n();
const route = useRoute();
const router = useRouter();
const session = useImansSession();
const canManage = computed(() => session.can('huvela.goals.manage'));
const cycles = useGoalCycles();

const asText = (value: unknown) => (typeof value === 'string' && value !== '' ? value : null);
const cycleId = computed<string | null>({
  get: () => asText(route.query.cycle) ?? defaultCycle(cycles.data ?? [])?.id ?? null,
  set: (value) => {
    void router.replace({ query: { ...route.query, cycle: value ?? undefined } });
  },
});
const unitId = computed<string | null>({
  get: () => asText(route.query.unit),
  set: (value) => {
    void router.replace({ query: { ...route.query, unit: value ?? undefined } });
  },
});
const cycleItems = computed(() => (cycles.data ?? []).map(cycle => ({ value: cycle.id, label: cycle.name })));
const cycleChoice = computed({
  get: () => cycleId.value ?? '',
  set: (value: string) => {
    cycleId.value = value;
  },
});
const formOpen = ref(false);

async function onSaved(goal: GoalDetail): Promise<void> {
  await router.push(`/huvela/goals/${goal.id}`);
}
</script>

<template>
  <HuvelaRegion
    :query="cycles"
    :empty="{ icon: 'i-lucide-calendar-range', title: t('huvela.goals.cycles.empty.title'), description: t('huvela.goals.plans.collective.no_cycles') }"
  >
    <template #default="{ data: allCycles }">
      <div class="flex flex-col gap-6">
        <div class="flex flex-col gap-3 @3xl:flex-row @3xl:items-end @3xl:justify-between">
          <div class="flex flex-col gap-3 @3xl:flex-row">
            <UFormField
              name="cycle"
              :label="t('huvela.goals.plans.fields.cycle')"
            >
              <USelect
                v-model="cycleChoice"
                class="w-full @3xl:w-64"
                :items="cycleItems"
              />
            </UFormField>
            <UFormField
              name="unit"
              :label="t('huvela.goals.plans.fields.unit')"
            >
              <UnitPicker
                v-model="unitId"
                name="unit"
                class="w-full @3xl:w-64"
                :placeholder="t('huvela.goals.plans.collective.all_units')"
                clearable
              />
            </UFormField>
          </div>
          <UButton
            v-if="canManage"
            :label="t('huvela.goals.plans.new')"
            icon="i-lucide-plus"
            color="primary"
            @click="formOpen = true"
          />
        </div>

        <CollectiveGoalList
          v-if="cycleId"
          :cycle-id="cycleId"
          :unit-id="unitId"
        />

        <GoalForm
          v-if="canManage"
          v-model:open="formOpen"
          :cycles="allCycles"
          collective
          :start="{ cycleId: cycleId ?? undefined, ownerKind: unitId ? 'org_unit' : 'organization', unitId }"
          @saved="onSaved"
        />
      </div>
    </template>
  </HuvelaRegion>
</template>
