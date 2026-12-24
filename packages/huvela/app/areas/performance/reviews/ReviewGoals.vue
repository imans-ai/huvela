<script setup lang="ts">
import type { GoalSnapshot } from './types';

defineProps<{ snapshot: GoalSnapshot }>();
const { t, n } = useI18n();
</script>

<template>
  <section class="flex flex-col gap-2">
    <h3 class="font-heading font-semibold text-highlighted">
      {{ t('huvela.performance.goals.title') }}
    </h3>
    <p
      v-if="!snapshot.goals.length"
      class="text-sm text-muted"
    >
      {{ t('huvela.performance.goals.empty') }}
    </p>
    <ul
      v-else
      role="list"
      class="flex flex-col gap-2"
    >
      <li
        v-for="goal in snapshot.goals"
        :key="goal.ref"
        class="flex flex-wrap gap-x-2"
      >
        <span>{{ goal.title }}</span>
        <span class="text-sm text-muted">
          {{ goal.attainment === null ? t('huvela.performance.goals.unmeasured') : n(goal.attainment, { style: 'percent', maximumFractionDigits: 2 }) }}
          <template v-if="!goal.final"> · {{ t('huvela.performance.goals.provisional') }}</template>
        </span>
      </li>
    </ul>
    <template v-if="snapshot.context.length">
      <h4 class="font-medium text-highlighted">
        {{ t('huvela.performance.goals.context') }}
      </h4>
      <ul
        role="list"
        class="flex flex-col gap-1 text-sm"
      >
        <li
          v-for="goal in snapshot.context"
          :key="goal.ref"
        >
          {{ goal.title }}
        </li>
      </ul>
    </template>
  </section>
</template>
