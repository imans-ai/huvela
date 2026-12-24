<script setup lang="ts">
/**
 * What the Person Record says above a tab that does not follow its "as of" date: the tab is shown
 * as of today, not on the date read.
 */
import { useTimeFormat } from '../../../../kernel/time';

defineProps<{ asOf: string }>();

const { t } = useI18n();
const format = useTimeFormat();
</script>

<template>
  <p
    class="flex items-start gap-2 text-sm text-muted"
    role="note"
  >
    <UIcon
      name="i-lucide-calendar-clock"
      class="mt-0.5 size-4 shrink-0"
      aria-hidden="true"
    />
    {{ t('huvela.people.movements_history.as_of.tab_today', { date: format.date(asOf) }) }}
  </p>
</template>
