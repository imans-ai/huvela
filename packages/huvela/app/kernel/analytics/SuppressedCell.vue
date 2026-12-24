<script setup lang="ts">
/**
 * A cell without a value: a dash and the reason, never a zero. The reason is text, so a screen
 * reader and a phone get it; `compact` puts it in a tooltip and keeps it for assistive technology.
 */
import { computed } from 'vue';
import { reasonKey } from './cells';
import type { CellReason, CellState } from './types';

const props = withDefaults(defineProps<{
  state: CellState;
  reason: CellReason | string | null;
  compact?: boolean;
}>(), { compact: false });

const { t } = useI18n();

const reason = computed(() => {
  const key = reasonKey({ state: props.state, reason: props.reason });
  return key ? t(key) : '';
});
</script>

<template>
  <UTooltip
    v-if="compact"
    :text="reason"
  >
    <span class="inline-flex items-center gap-1 text-muted">
      <span aria-hidden="true">—</span>
      <span class="sr-only">{{ reason }}</span>
    </span>
  </UTooltip>
  <span
    v-else
    class="inline-flex flex-col gap-1"
  >
    <span
      class="text-muted"
      aria-hidden="true"
    >—</span>
    <span class="text-xs text-muted">{{ reason }}</span>
  </span>
</template>
