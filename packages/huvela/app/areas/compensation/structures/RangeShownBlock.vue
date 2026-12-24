<script setup lang="ts">
/**
 * A range as a person or a manager may see it: the bar when the structure shares it with them,
 * "not shared" when it does not, or why there is no range at all (never zero, never an error).
 */
import type { RangeShown } from './model';
import RangeBar from './RangeBar.vue';

defineProps<{ range: RangeShown }>();
const { t } = useI18n();
</script>

<template>
  <div
    v-if="range.status === 'shown'"
    class="flex flex-col gap-2"
  >
    <span class="text-sm text-muted">
      {{ t('huvela.compensation.me.range_line', { grade: range.range.grade.name, structure: range.range.structureName }) }}
    </span>
    <RangeBar
      :range="range.range"
      :currency="range.range.currency"
      :step="range.range.step"
    />
  </div>
  <p
    v-else-if="range.status === 'not_shared'"
    class="text-sm text-muted"
  >
    {{ t('huvela.compensation.me.not_shared') }}
  </p>
  <p
    v-else
    class="text-sm text-muted"
  >
    {{ t(`huvela.compensation.me.no_range.${range.reason}`) }}
  </p>
</template>
