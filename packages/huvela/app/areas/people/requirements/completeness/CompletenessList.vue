<script setup lang="ts">
/**
 * Completeness findings as a list: what is missing, invalid, waiting for verification or expiring,
 * whether it blocks the purpose or only warns, where the rule comes from and how to fix it.
 * Embeddable: the Employment tab, "My record", and any area that asks about its own purpose. Shows
 * a calm "nothing missing" line when there is no finding.
 */
import { computed } from 'vue';
import { FINDING_COLORS, type Finding } from './types';

const props = defineProps<{ findings: readonly Finding[] }>();

const { t } = useI18n();
const KEY = 'huvela.people.requirements_completeness';
const label = (key: string, fallback: string) => {
  const text = t(key);
  return text === key ? fallback : text;
};
const rows = computed(() => props.findings);
const name = (finding: Finding) => label(finding.requirement.labelKey, finding.requirement.documentType ?? finding.requirement.field ?? finding.requirement.key);
</script>

<template>
  <p
    v-if="rows.length === 0"
    class="text-sm text-muted"
  >
    {{ t(`${KEY}.list.complete`) }}
  </p>
  <ul
    v-else
    role="list"
    class="grid grid-cols-1 gap-2"
  >
    <li
      v-for="finding in rows"
      :key="finding.requirement.key"
      class="flex flex-col gap-2 rounded-md border border-default p-3 @3xl:flex-row @3xl:items-center"
    >
      <div class="min-w-0 flex-1">
        <p class="font-medium text-highlighted">
          {{ name(finding) }}
        </p>
        <p class="mt-1 text-sm text-muted">
          {{ t(finding.fix.labelKey) }} · {{ t(`${KEY}.sources.${finding.source}`) }}
        </p>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <UBadge
          :label="t(`${KEY}.severities.${finding.severity}`)"
          :color="finding.severity === 'block' ? 'error' : 'neutral'"
          variant="outline"
        />
        <UBadge
          :label="t(`${KEY}.statuses.${finding.status}`)"
          :color="FINDING_COLORS[finding.status]"
          variant="subtle"
        />
      </div>
    </li>
  </ul>
</template>
