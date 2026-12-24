<script setup lang="ts">
/**
 * Who else is away (and, for a manager or HR, has a request pending) while a request runs:
 * information for the request form and the approval step, never a block.
 */
import type { CoverageEntry } from './types';
import { useTimeFormat } from '../../../kernel/time';

defineProps<{ entries: readonly CoverageEntry[] }>();

const { t } = useI18n();
const format = useTimeFormat();
</script>

<template>
  <section class="flex flex-col gap-2">
    <ImansSectionHeader :title="t('huvela.time_off_requests.coverage.title')" />
    <p
      v-if="entries.length === 0"
      class="text-sm text-muted"
    >
      {{ t('huvela.time_off_requests.coverage.nobody') }}
    </p>
    <ul
      v-else
      role="list"
      class="flex flex-col gap-1 text-sm"
    >
      <li
        v-for="entry in entries"
        :key="`${entry.relationshipId}-${entry.from}-${entry.kind}`"
      >
        {{ t(`huvela.time_off_requests.coverage.${entry.kind}`, { name: entry.name, from: format.date(entry.from), to: format.date(entry.to) }) }}
      </li>
    </ul>
  </section>
</template>
