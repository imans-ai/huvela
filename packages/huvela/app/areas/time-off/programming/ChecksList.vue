<script setup lang="ts">
/**
 * The checks of a programming as the Country Pack reported them (ADR 0034), worst first: an error
 * cannot proceed, an exception needs an override with a reason, a warning informs, and a check
 * that needs review names the missing fact. Each line cites the law.
 */
import { computed } from 'vue';
import { LEVEL_COLOR, checkText, sortIssues } from './logic';
import type { ProgrammingIssue } from './types';

const props = defineProps<{ issues: readonly ProgrammingIssue[]; regimeCode: string }>();
const { t } = useI18n();
const sorted = computed(() => sortIssues(props.issues));
const periodLabel = (issue: ProgrammingIssue) => (issue.periodIndex === null ? null : t('huvela.time_off_programming.checks.period', { number: issue.periodIndex + 1 }));
</script>

<template>
  <div
    v-if="sorted.length === 0"
    class="flex items-center gap-2 text-success"
  >
    <UIcon name="i-lucide-circle-check" />
    <span>{{ t('huvela.time_off_programming.checks.none') }}</span>
  </div>
  <ul
    v-else
    class="flex flex-col gap-2"
    :aria-label="t('huvela.time_off_programming.checks.title')"
  >
    <li
      v-for="(issue, index) in sorted"
      :key="`${issue.code}-${issue.periodIndex ?? 'all'}-${index}`"
      class="flex flex-col gap-1"
    >
      <div class="flex flex-wrap items-center gap-2">
        <UBadge
          :label="t(`huvela.time_off_programming.checks.levels.${issue.level}`)"
          :color="LEVEL_COLOR[issue.level]"
          variant="subtle"
        />
        <span
          v-if="periodLabel(issue)"
          class="text-sm text-muted"
        >{{ periodLabel(issue) }}</span>
      </div>
      <p>{{ checkText(regimeCode, issue, (key, params, count) => count === undefined ? t(key, params) : t(key, params, count)) }}</p>
      <p class="text-sm text-muted">
        {{ issue.reference }}
      </p>
    </li>
  </ul>
</template>
