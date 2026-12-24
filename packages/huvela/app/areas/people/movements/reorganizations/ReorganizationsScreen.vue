<script setup lang="ts">
/**
 * The body of `/huvela/people/reorganizations`: the Reorganization plans by state, newest first;
 * the one chosen (`?plan=` in the address) opens in the planner on the org canvas, which takes the
 * page's width, with "All plans" back to the list. "New plan" opens the form, then the planner.
 */
import { computed, ref } from 'vue';
import { HuvelaRegion } from '../../../../kernel/screens';
import { useTimeFormat } from '../../../../kernel/time';
import ReorganizationForm from './ReorganizationForm.vue';
import ReorganizationPlanner from './ReorganizationPlanner.vue';
import { useReorganizations } from './queries';
import { REORGANIZATION_STATES, type ReorganizationState, STATE_COLORS } from './types';

const ALL = 'all';

const { t } = useI18n();
const route = useRoute();
const router = useRouter();
const format = useTimeFormat();
const state = ref<ReorganizationState | typeof ALL>(ALL);
const plans = useReorganizations(() => (state.value === ALL ? null : state.value));
const creating = ref(false);

const selected = computed(() => (typeof route.query.plan === 'string' && route.query.plan !== '' ? route.query.plan : null));

function choose(id: string | null): void {
  router.replace({ query: id ? { plan: id } : {} });
}

async function onSaved(id: string) {
  await plans.refresh();
  choose(id);
}

const stateItems = computed<{ value: ReorganizationState | typeof ALL; label: string }[]>(() => [
  { value: ALL, label: t('huvela.people.movements_reorganizations.list.all_states') },
  ...REORGANIZATION_STATES.map(value => ({ value, label: t(`huvela.people.movements_reorganizations.states.${value}`) })),
]);
const empty = computed(() => ({
  icon: 'i-lucide-git-fork',
  title: t('huvela.people.movements_reorganizations.list.empty.title'),
  description: t('huvela.people.movements_reorganizations.list.empty.description'),
  actionLabel: t('huvela.people.movements_reorganizations.list.new'),
}));
</script>

<template>
  <ReorganizationPlanner
    v-if="selected"
    :key="selected"
    :plan-id="selected"
    @changed="plans.refresh()"
    @back="choose(null)"
  />
  <div
    v-else
    class="flex flex-col gap-4"
  >
    <div class="flex flex-wrap items-end gap-3">
      <USelect
        v-model="state"
        :items="stateItems"
        :aria-label="t('huvela.people.movements_reorganizations.list.state_filter')"
      />
      <UButton
        :label="t('huvela.people.movements_reorganizations.list.new')"
        icon="i-lucide-plus"
        color="primary"
        @click="creating = true"
      />
    </div>
    <HuvelaRegion
      :query="plans"
      :empty="empty"
      @empty-action="creating = true"
    >
      <template #default="{ data }">
        <p
          v-if="data.length === 0"
          class="text-sm text-muted"
        >
          {{ t('huvela.people.movements_reorganizations.list.no_results') }}
        </p>
        <ul
          v-else
          class="flex flex-col"
          :aria-label="t('huvela.people.nav.reorganizations')"
        >
          <li
            v-for="item in data"
            :key="item.id"
            class="border-b border-default last:border-b-0"
          >
            <button
              type="button"
              class="flex min-h-16 w-full flex-col items-start gap-1 py-3 text-left"
              @click="choose(item.id)"
            >
              <span class="font-medium text-highlighted">{{ item.name }}</span>
              <span class="text-sm text-muted">
                {{ format.date(item.effectiveDate) }} · {{ t('huvela.people.movements_reorganizations.list.operations', { count: item.operationCount }, item.operationCount) }} · {{ t('huvela.people.movements_reorganizations.list.people', { count: item.moveCount }, item.moveCount) }}
              </span>
              <UBadge
                :label="t(`huvela.people.movements_reorganizations.states.${item.state}`)"
                :color="STATE_COLORS[item.state]"
                variant="subtle"
              />
            </button>
          </li>
        </ul>
      </template>
    </HuvelaRegion>
  </div>
  <ReorganizationForm
    v-model:open="creating"
    @saved="onSaved"
  />
</template>
