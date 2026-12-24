<script setup lang="ts">
/**
 * The comparison of one relationship with one Job's profile: each competency the Job expects, the
 * expected level beside the latest assessed one as a pair of bars, and whether it is met, not met
 * or not assessed, in words and with an icon. Mounted once a Job is chosen.
 */
import { HuvelaRegion } from '../../../kernel/screens';
import { levelPercent, localized } from '../model';
import { useJobComparison } from './queries';

const props = defineProps<{ relationshipId: string; targetJobId: string; leads: boolean }>();
const { t, locale } = useI18n();
const comparison = useJobComparison(() => ({ relationshipId: props.relationshipId, targetJobId: props.targetJobId, leads: props.leads }));

const STATE_ICONS: Readonly<Record<string, string>> = {
  met: 'i-lucide-circle-check',
  not_met: 'i-lucide-circle-arrow-down',
  not_assessed: 'i-lucide-circle-dashed',
};
</script>

<template>
  <HuvelaRegion
    :query="comparison"
    :empty="{ icon: 'i-lucide-target', title: t('huvela.competencies.comparison.empty') }"
  >
    <template #default="{ data }">
      <ul class="flex flex-col divide-y divide-default">
        <li
          v-for="entry in data.entries"
          :key="entry.competencyId"
          class="flex flex-col gap-2 py-3"
        >
          <div class="flex flex-wrap items-center gap-2">
            <span class="font-medium text-highlighted">{{ localized(entry.name, locale) }}</span>
            <UBadge
              :label="t(`huvela.competencies.comparison.states.${entry.state}`)"
              :icon="STATE_ICONS[entry.state]"
              color="neutral"
              variant="outline"
            />
          </div>
          <div class="grid grid-cols-1 gap-2 @3xl:grid-cols-2">
            <div class="flex flex-col gap-1">
              <span class="text-xs text-muted">
                {{ t('huvela.competencies.standing.expected', { level: entry.expectedLevel, name: localized(entry.expectedLevelName, locale) }) }}
              </span>
              <div class="h-2 w-full rounded-full bg-elevated">
                <div
                  class="h-2 rounded-full bg-inverted/40"
                  :style="{ width: `${levelPercent(entry.expectedLevel, entry.levelCount)}%` }"
                />
              </div>
            </div>
            <div
              v-if="entry.assessed"
              class="flex flex-col gap-1"
            >
              <span class="text-xs text-muted">
                {{ t('huvela.competencies.comparison.assessed', { level: entry.assessed.level, name: localized(entry.assessed.levelName, locale), source: t(`huvela.competencies.sources.${entry.assessed.source.kind}`) }) }}
              </span>
              <div class="h-2 w-full rounded-full bg-elevated">
                <div
                  class="h-2 rounded-full bg-primary"
                  :style="{ width: `${levelPercent(entry.assessed.level, entry.levelCount)}%` }"
                />
              </div>
            </div>
          </div>
          <span
            v-if="entry.incomparable"
            class="text-xs text-muted"
          >
            {{ t('huvela.competencies.standing.incomparable') }}
          </span>
        </li>
      </ul>
      <UAlert
        v-if="data.assessedHidden"
        color="neutral"
        variant="subtle"
        icon="i-lucide-eye-off"
        :title="t('huvela.competencies.standing.hidden_title')"
      />
    </template>
  </HuvelaRegion>
</template>
