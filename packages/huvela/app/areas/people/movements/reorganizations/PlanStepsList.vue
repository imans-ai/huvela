<script setup lang="ts">
/**
 * The steps of a Reorganization plan in the order they apply, the canvas's list twin: each step in
 * words with its icon, a button that shows its unit on the chart, and one that removes it (with the
 * steps placed under a unit it creates). Undo and redo sit above the list, with `Ctrl+Z` and
 * `Ctrl+Shift+Z` outside a text field. The planner saves every change through the plan command.
 */
import { useEventListener } from '@vueuse/core';
import { computed } from 'vue';
import { type PlanStep, VERB_ICONS, stepText, unitOfStep } from './planner';

const props = defineProps<{
  steps: readonly PlanStep[];
  canUndo: boolean;
  canRedo: boolean;
  editable: boolean;
  saving: boolean;
  nameOf: (id: string | null) => string;
}>();
const emit = defineEmits<{ undo: []; redo: []; remove: [index: number]; show: [unitId: string] }>();

const { t } = useI18n();
const prefix = 'huvela.people.movements_reorganizations.planner.steps';
const texts = computed(() => props.steps.map((step) => {
  const text = stepText(step, props.steps, props.nameOf);
  return t(`${prefix}.${text.key}`, text.params);
}));

useEventListener('keydown', (event: KeyboardEvent) => {
  if (!props.editable || props.saving || !(event.ctrlKey || event.metaKey) || event.altKey || event.key.toLowerCase() !== 'z') return;
  const target = event.target;
  if (target instanceof HTMLElement && (target.isContentEditable || target.closest('input, textarea, select'))) return;
  if (event.shiftKey ? !props.canRedo : !props.canUndo) return;
  event.preventDefault();
  if (event.shiftKey) emit('redo');
  else emit('undo');
});
</script>

<template>
  <section
    class="flex flex-col gap-3"
    :aria-label="t(`${prefix}.title`)"
  >
    <div class="flex flex-wrap items-center justify-between gap-2">
      <h3 class="text-sm font-medium text-highlighted">
        {{ t(`${prefix}.title`) }}
      </h3>
      <div
        v-if="editable"
        class="flex items-center gap-2"
      >
        <UButton
          :label="t(`${prefix}.undo`)"
          icon="i-lucide-undo-2"
          color="neutral"
          variant="outline"
          :disabled="!canUndo || saving"
          @click="emit('undo')"
        />
        <UButton
          :label="t(`${prefix}.redo`)"
          icon="i-lucide-redo-2"
          color="neutral"
          variant="outline"
          :disabled="!canRedo || saving"
          @click="emit('redo')"
        />
      </div>
    </div>
    <p
      v-if="editable"
      class="hidden flex-wrap items-center gap-1 text-xs text-muted @3xl:flex"
      aria-hidden="true"
    >
      <UKbd value="ctrl" /><UKbd value="Z" /> {{ t(`${prefix}.undo`) }} ·
      <UKbd value="ctrl" /><UKbd value="shift" /><UKbd value="Z" /> {{ t(`${prefix}.redo`) }}
    </p>
    <p class="text-sm text-muted">
      {{ t(`${prefix}.description`) }}
    </p>
    <p
      v-if="steps.length === 0"
      class="text-sm text-muted"
    >
      {{ editable ? t(`${prefix}.empty`) : t(`${prefix}.none`) }}
    </p>
    <ol
      v-else
      class="flex flex-col"
    >
      <li
        v-for="(step, index) in steps"
        :key="`${index}-${step.operation.op}`"
        class="flex min-h-16 items-center gap-3 border-b border-default py-2 last:border-b-0"
      >
        <span
          class="w-6 shrink-0 text-right text-sm tabular-nums text-muted"
          aria-hidden="true"
        >{{ index + 1 }}</span>
        <UIcon
          :name="VERB_ICONS[step.operation.op]"
          class="size-5 shrink-0 text-primary"
          aria-hidden="true"
        />
        <span class="min-w-0 flex-1 text-sm text-default">{{ texts[index] }}</span>
        <ImansIconButton
          v-if="unitOfStep(step)"
          icon="i-lucide-locate-fixed"
          :label="t(`${prefix}.show`, { step: texts[index] })"
          @click="emit('show', unitOfStep(step)!)"
        />
        <ImansIconButton
          v-if="editable"
          icon="i-lucide-trash-2"
          :label="t(`${prefix}.remove`, { step: texts[index] })"
          :disabled="saving"
          @click="emit('remove', index)"
        />
      </li>
    </ol>
  </section>
</template>
