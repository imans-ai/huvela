<script setup lang="ts">
/**
 * Days that need attention (module map: `AttentionList`): one row per person and day with its open
 * findings, worst first, each with its severity in words and an icon. A manager or a time
 * specialist (`acknowledgeAs`) acknowledges a warning in one tap, and says "no absence" for a day
 * without marks; any other finding that blocks closing is resolved by its own path (a treatment, an
 * absence, a roster), never acknowledged. `linkTo` builds the day's page for a row. One column of
 * rows at every width (For me and My team pages carry no tables).
 */
import AcknowledgeButton from './AcknowledgeButton.vue';
import { type AttentionRow, openFindings, severityColor, severityIcon } from './types';

const props = withDefaults(defineProps<{
  rows: readonly AttentionRow[];
  /** Who acknowledges: `team` (the manager) or `time` (a specialist); `null` shows no action. */
  acknowledgeAs?: 'team' | 'time' | null;
  showNames?: boolean;
  linkTo?: ((row: AttentionRow) => string) | null;
}>(), { acknowledgeAs: null, showNames: true, linkTo: null });
const emit = defineEmits<{ changed: [] }>();

const { t, locale } = useI18n();
const KEY = 'huvela.worktime.results';

const dateLabel = (date: string) => new Intl.DateTimeFormat(locale.value, { weekday: 'short', day: '2-digit', month: 'short', timeZone: 'UTC' }).format(new Date(`${date}T12:00:00Z`));
const heading = (row: AttentionRow) => (props.showNames && row.name ? `${row.name} · ${dateLabel(row.date)}` : dateLabel(row.date));
</script>

<template>
  <ul
    role="list"
    class="flex flex-col"
  >
    <li
      v-for="row in props.rows"
      :key="`${row.relationshipId}:${row.date}`"
      class="flex min-h-16 flex-col gap-2 border-b border-default py-3 last:border-b-0"
    >
      <div class="flex flex-wrap items-baseline justify-between gap-2">
        <ULink
          v-if="props.linkTo"
          :to="props.linkTo(row)"
          class="font-medium text-highlighted"
        >
          {{ heading(row) }}
        </ULink>
        <span
          v-else
          class="font-medium text-highlighted"
        >
          {{ heading(row) }}
        </span>
        <span
          v-if="row.blocking > 0"
          class="flex items-center gap-1 text-sm text-error"
        >
          <UIcon
            name="i-lucide-octagon-alert"
            class="size-4"
          />
          {{ t(`${KEY}.attention.blocking`, { count: row.blocking }, row.blocking) }}
        </span>
      </div>
      <ul
        role="list"
        class="flex flex-col gap-2"
      >
        <li
          v-for="finding in openFindings(row.findings)"
          :key="`${finding.kind}:${finding.anchor}`"
          class="flex flex-wrap items-center justify-between gap-2"
        >
          <span class="flex flex-wrap items-center gap-2">
            <UBadge
              :color="severityColor(finding.severity)"
              :icon="severityIcon(finding.severity)"
              variant="subtle"
              :label="t(`${KEY}.severities.${finding.severity}`)"
            />
            <span>{{ t(`${KEY}.findings.${finding.kind}.title`) }}</span>
          </span>
          <AcknowledgeButton
            v-if="props.acknowledgeAs && finding.acknowledgeable"
            :as="props.acknowledgeAs"
            :relationship-id="row.relationshipId"
            :date="row.date"
            :finding="finding"
            @done="emit('changed')"
          />
        </li>
      </ul>
    </li>
  </ul>
</template>
