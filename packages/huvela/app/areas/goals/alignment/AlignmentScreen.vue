<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { HuvelaRegion, useHuvelaQuery } from '../../../kernel/screens';
import { GraphCanvas, useGraphCanvasCopy } from '../../../kernel/visual';
import { useGoalCycles } from '../cycles';
import { cycleChoices } from './cycle-choices';

interface Card { id: string; title: string; status: string | null; progress: { value: number | null; coverage: number } | null }
interface Node extends Card { depth: number; restrictedContributions: number; restrictedParent: boolean }
interface Edge { id: string; sourceGoalId: string; targetGoalId: string; kind: string; primary: boolean }
interface Unit { id: string; name: string; closed: boolean; goals: Card[]; adoption: { eligible: number; withPlan: number; stale: number } | null }
interface Alignment { nodes?: Node[]; unaligned?: Card[]; units?: Unit[]; organization?: Card[]; links: Edge[] }

const props = defineProps<{ mode: 'tree' | 'map' }>();
const { t, locale } = useI18n();
const route = useRoute();
const router = useRouter();
const cycle = ref('');
const cycles = useGoalCycles();
// The cycle query may be cached during hydration but still pending during server setup.
// Defer the dependent query and its placeholder until the first client render has matched SSR.
const mounted = ref(false);
onMounted(() => {
  mounted.value = true;
});
const choices = computed(() => cycleChoices(cycles.data, mounted.value));
const goalId = computed(() => props.mode === 'tree' && typeof route.query.goalId === 'string' ? route.query.goalId : undefined);
const cycleId = computed(() => cycle.value || choices.value[0]?.value);
const query = useHuvelaQuery<Alignment>(() => `/api/huvela/ui/goals/${props.mode}`, {
  query: computed(() => goalId.value ? { goalId: goalId.value } : cycleId.value ? { cycleId: cycleId.value } : {}),
  isEmpty: data => !(data.nodes?.length || data.units?.length || data.organization?.length || data.unaligned?.length),
});
const copy = useGraphCanvasCopy();
const percent = (value: number) => new Intl.NumberFormat(locale.value, { style: 'percent', maximumFractionDigits: 0 }).format(value);
const metrics = (card: Card) => card.progress?.value == null ? '' : t('huvela.goals_alignment.progress', { value: percent(card.progress.value), coverage: percent(card.progress.coverage) });
const graphCards = (data: Alignment) => data.nodes ?? [...(data.organization ?? []), ...(data.units ?? []).flatMap(unit => unit.goals)];
const graphNodes = (data: Alignment) => graphCards(data).map(card => ({ id: card.id, label: card.title, data: { ...card, unit: data.units?.find(unit => unit.goals.some(goal => goal.id === card.id))?.name ?? null } }));
const graphEdges = (data: Alignment) => data.links.filter(edge => props.mode === 'map' || edge.primary).map(edge => ({ id: edge.id, source: edge.targetGoalId, target: edge.sourceGoalId, style: edge.primary ? 'solid' as const : 'dashed' as const }));
const titleOf = (data: Alignment, id: string) => graphCards(data).find(card => card.id === id)?.title ?? '';
</script>

<template>
  <div class="flex flex-col gap-4">
    <UFormField
      v-if="!goalId"
      :label="t('huvela.goals_alignment.cycle')"
    >
      <USelect
        v-model="cycle"
        :items="choices"
        :placeholder="choices[0]?.label"
      />
    </UFormField>
    <HuvelaRegion
      :query="query"
      :empty="{ icon: 'i-lucide-network', title: t('huvela.goals_alignment.empty') }"
    >
      <template #default="{ data }">
        <div
          v-if="graphCards(data).length"
          class="hidden h-96 @3xl:block"
        >
          <GraphCanvas
            :nodes="graphNodes(data)"
            :edges="graphEdges(data)"
            :copy="copy"
            :show-toggle="false"
            @open="router.push(`/huvela/goals/${$event}`)"
          >
            <template #node="{ node }">
              <div class="flex h-full flex-col gap-1 rounded-md border border-default bg-default p-2 text-sm">
                <strong>{{ node.data.title }}</strong>
                <span v-if="node.data.unit">{{ node.data.unit }}</span>
                <span v-if="node.data.status">{{ t(`huvela.goals.plans.statuses.${node.data.status}`) }}</span>
                <span>{{ metrics(node.data) }}</span>
              </div>
            </template>
          </GraphCanvas>
        </div>
        <ol
          v-if="data.nodes?.length"
          class="flex flex-col gap-2"
        >
          <li
            v-for="node in data.nodes"
            :key="node.id"
            :style="{ marginInlineStart: `${Math.min(6, node.depth)}rem` }"
            class="rounded-md border border-default p-3"
          >
            <NuxtLink
              :to="`/huvela/goals/${node.id}`"
              class="font-medium hover:underline"
            >{{ node.title }}</NuxtLink>
            <p
              v-if="node.status"
              class="text-sm text-muted"
            >
              {{ t(`huvela.goals.plans.statuses.${node.status}`) }} · {{ metrics(node) }}
            </p>
            <p
              v-if="node.restrictedContributions"
              class="text-sm text-muted"
            >
              {{ t('huvela.goals_alignment.restricted', node.restrictedContributions) }}
            </p>
            <p
              v-if="node.restrictedParent"
              class="text-sm text-muted"
            >
              {{ t('huvela.goals_alignment.restricted_parent') }}
            </p>
          </li>
        </ol>
        <section
          v-if="data.unaligned?.length || data.organization?.length"
          class="flex flex-col gap-2"
        >
          <h2 class="font-semibold">
            {{ t(mode === 'tree' ? 'huvela.goals_alignment.unaligned' : 'huvela.goals_alignment.organization') }}
          </h2>
          <ul>
            <li
              v-for="card in data.unaligned ?? data.organization"
              :key="card.id"
            >
              <NuxtLink
                :to="`/huvela/goals/${card.id}`"
                class="hover:underline"
              >{{ card.title }}</NuxtLink> {{ metrics(card) }}
            </li>
          </ul>
        </section>
        <section
          v-for="unit in data.units"
          :key="unit.id"
          class="rounded-md border border-default p-3"
        >
          <h2 class="font-semibold">
            {{ unit.name }}
          </h2>
          <UBadge
            v-if="unit.closed"
            color="neutral"
            variant="subtle"
            :label="t('huvela.goals_alignment.closed')"
          />
          <p
            v-if="unit.adoption"
            class="text-sm text-muted"
          >
            {{ t('huvela.goals_alignment.adoption', unit.adoption) }}
          </p>
          <ul>
            <li
              v-for="card in unit.goals"
              :key="card.id"
            >
              <NuxtLink
                :to="`/huvela/goals/${card.id}`"
                class="hover:underline"
              >{{ card.title }}</NuxtLink> {{ metrics(card) }}
            </li>
          </ul>
        </section>
        <section
          v-if="mode === 'map' && data.links.length"
          class="flex flex-col gap-2"
        >
          <h2 class="font-semibold">
            {{ t('huvela.goals_alignment.links') }}
          </h2>
          <ul>
            <li
              v-for="edge in data.links"
              :key="edge.id"
            >
              {{ t(`huvela.goals_alignment.${edge.kind}`, { from: titleOf(data, edge.sourceGoalId), to: titleOf(data, edge.targetGoalId) }) }}
            </li>
          </ul>
        </section>
      </template>
    </HuvelaRegion>
  </div>
</template>
