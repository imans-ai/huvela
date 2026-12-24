<script setup lang="ts">
/**
 * Whether a relationship is Cleared to Start, as a badge with an icon and words (never colour
 * alone) and, with `detailed`, the reasons the reader may see beneath it. A reader who sees the
 * state alone (the line manager) reads "HR is handling it"; reasons the reader may not see (the
 * exam's, without the health class) are counted, never named. It stops no date.
 */
import { computed } from 'vue';
import type { ClearanceState, ClearanceView } from './types';

const props = withDefaults(defineProps<{ state: ClearanceState | null; clearance?: ClearanceView | null; detailed?: boolean }>(), { clearance: null, detailed: false });

const { t } = useI18n();

const label = computed(() => (props.state === null ? t('huvela.journeys.hiring.clearance.unknown') : t(`huvela.journeys.hiring.clearance.states.${props.state}`)));
const icon = computed(() => (props.state === 'cleared' ? 'i-lucide-shield-check' : props.state === 'not_cleared' ? 'i-lucide-shield-alert' : 'i-lucide-shield-question'));
const color = computed<'success' | 'warning' | 'neutral'>(() => (props.state === 'cleared' ? 'success' : props.state === 'not_cleared' ? 'warning' : 'neutral'));
const hidden = computed(() => props.clearance?.hidden ?? 0);
</script>

<template>
  <div class="flex flex-col gap-2">
    <UBadge
      :icon="icon"
      :label="label"
      :color="color"
      variant="subtle"
      class="self-start"
    />
    <template v-if="detailed && clearance && clearance.state === 'not_cleared'">
      <p
        v-if="clearance.reasons === null"
        class="text-sm text-muted"
      >
        {{ t('huvela.journeys.hiring.clearance.handled_by_hr') }}
      </p>
      <ul
        v-else
        role="list"
        class="flex flex-col gap-1 text-sm text-default"
      >
        <li
          v-for="(reason, index) in clearance.reasons"
          :key="`${reason.code}-${index}`"
          class="flex items-start gap-2"
        >
          <UIcon
            name="i-lucide-dot"
            class="mt-0.5 size-4 shrink-0 text-muted"
          />
          <span>{{ t(reason.labelKey) }}</span>
        </li>
        <li
          v-if="hidden > 0"
          class="flex items-start gap-2 text-muted"
        >
          <UIcon
            name="i-lucide-eye-off"
            class="mt-0.5 size-4 shrink-0"
          />
          <span>{{ t('huvela.journeys.hiring.clearance.hidden', { count: hidden }, hidden) }}</span>
        </li>
      </ul>
    </template>
  </div>
</template>
