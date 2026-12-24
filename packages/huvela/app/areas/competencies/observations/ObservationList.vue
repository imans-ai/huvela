<script setup lang="ts">
/**
 * A Person's Competency Observations, newest first: the competency, where the Observation came from
 * (an icon and its label), the date and the note. An Observation has no level; the list says so
 * once. When some exist that the viewer may not read, a line says why instead of an empty list.
 */
import { computed } from 'vue';
import { localized } from '../model';
import { type Observation, sourceIcon } from './model';

const props = withDefaults(defineProps<{
  observations: readonly Observation[];
  hidden?: boolean;
}>(), { hidden: false });

const { t, locale } = useI18n();
const format = useImansFormat();

const rows = computed(() => props.observations.map(row => ({
  ...row,
  label: localized(row.name, locale.value),
  sourceLabel: t(`huvela.competencies.sources.${row.source}`),
  icon: sourceIcon(row.source),
})));
</script>

<template>
  <div class="flex flex-col gap-2">
    <p class="text-sm text-muted">
      {{ t('huvela.competencies.observations.no_level') }}
    </p>
    <ul
      v-if="rows.length > 0"
      class="flex flex-col divide-y divide-default"
    >
      <li
        v-for="row in rows"
        :key="row.id"
        class="flex gap-3 py-3"
      >
        <UIcon
          :name="row.icon"
          class="mt-1 size-4 shrink-0 text-muted"
          aria-hidden="true"
        />
        <div class="flex min-w-0 flex-col gap-1">
          <span class="font-medium text-highlighted">{{ row.label }}</span>
          <span class="text-xs text-muted">
            {{ t('huvela.competencies.observations.line', { source: row.sourceLabel, date: format.date(row.observedOn) }) }}
          </span>
          <p
            v-if="row.note"
            class="text-sm"
          >
            {{ row.note }}
          </p>
        </div>
      </li>
    </ul>
    <p
      v-else-if="!hidden"
      class="text-sm text-muted"
    >
      {{ t('huvela.competencies.observations.none') }}
    </p>
    <UAlert
      v-if="hidden"
      color="neutral"
      variant="subtle"
      icon="i-lucide-eye-off"
      :title="t('huvela.competencies.observations.hidden')"
    />
  </div>
</template>
