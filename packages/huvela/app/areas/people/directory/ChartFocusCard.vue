<script setup lang="ts" generic="D">
/**
 * The phone's org chart: the focused box with its parent above and its children below, each a card
 * at least `min-h-16` tall that a tap focuses. A box with children not loaded yet shows "Show n
 * more", which asks the page for them. The card's contents are the page's (`#card`); this
 * component only lays out the parent, the focus and the children and moves the focus.
 */
import { computed } from 'vue';
import type { GraphNode } from '../../../kernel/visual';
import { type ChartGraph, focusCard } from './chart-graph';

const props = defineProps<{
  graph: ChartGraph<D>;
  /** Copy, already translated. */
  upLabel: (name: string) => string;
  aboveLabel: string;
  belowLabel: string;
  noChildrenLabel: string;
  moreLabel: (count: number) => string;
}>();
const selected = defineModel<string | null>('selected', { default: null });
const emit = defineEmits<{ expand: [id: string] }>();

defineSlots<{
  card(props: { node: GraphNode<D>; focused: boolean }): unknown;
}>();

const card = computed(() => focusCard(props.graph, selected.value));
const nameOf = (node: GraphNode<D>) => node.label ?? node.id;
</script>

<template>
  <section
    v-if="card.node"
    class="flex flex-col gap-4"
  >
    <div
      v-if="card.parent"
      class="flex flex-col gap-1"
    >
      <h3 class="text-xs font-medium text-muted">
        {{ aboveLabel }}
      </h3>
      <button
        type="button"
        class="min-h-16 w-full rounded-md text-start focus-visible:outline-2 focus-visible:outline-primary"
        :aria-label="upLabel(nameOf(card.parent))"
        @click="selected = card.parent?.id ?? selected"
      >
        <slot
          name="card"
          :node="card.parent"
          :focused="false"
        />
      </button>
    </div>
    <div
      class="min-h-16 rounded-md ring-2 ring-primary"
      aria-current="true"
    >
      <slot
        name="card"
        :node="card.node"
        :focused="true"
      />
    </div>
    <div class="flex flex-col gap-1">
      <h3 class="text-xs font-medium text-muted">
        {{ belowLabel }}
      </h3>
      <ul
        v-if="card.children.length > 0"
        class="flex flex-col gap-2"
      >
        <li
          v-for="child in card.children"
          :key="child.id"
        >
          <button
            type="button"
            class="min-h-16 w-full rounded-md text-start focus-visible:outline-2 focus-visible:outline-primary"
            @click="selected = child.id"
          >
            <slot
              name="card"
              :node="child"
              :focused="false"
            />
          </button>
        </li>
      </ul>
      <p
        v-else-if="(card.node.more ?? 0) === 0"
        class="text-sm text-muted"
      >
        {{ noChildrenLabel }}
      </p>
      <UButton
        v-if="(card.node.more ?? 0) > 0"
        :label="moreLabel(card.node.more ?? 0)"
        icon="i-lucide-chevrons-down"
        color="neutral"
        variant="outline"
        class="min-h-16 justify-center"
        @click="emit('expand', card.node?.id ?? '')"
      />
    </div>
  </section>
</template>
