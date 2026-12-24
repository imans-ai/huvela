<script setup lang="ts">
/**
 * The profile one Job resolves to on a date: each expected level with the scope it came from and
 * the less specific scopes it overrides. With `leads`, as for someone in that Job who leads others.
 * Mounted only once a Job is chosen.
 */
import { HuvelaRegion } from '../../kernel/screens';
import ProfileSourceBadge from './ProfileSourceBadge.vue';
import { localized } from './model';
import { useJobProfile } from './queries';

const props = defineProps<{ jobId: string; on: string; leads: boolean }>();
const { t, locale } = useI18n();
const jobProfile = useJobProfile(() => ({ jobId: props.jobId, on: props.on, leads: props.leads }));
</script>

<template>
  <HuvelaRegion
    :query="jobProfile"
    :empty="{ icon: 'i-lucide-target', title: t('huvela.competencies.profiles.resolved.empty') }"
  >
    <template #default="{ data }">
      <ul class="flex flex-col divide-y divide-default">
        <li
          v-for="entry in data.entries"
          :key="entry.competencyId"
          class="flex flex-col gap-1 py-2"
        >
          <span class="font-medium text-highlighted">{{ localized(entry.name, locale) }}</span>
          <span class="text-sm">
            {{ t('huvela.competencies.levels.numbered', { level: entry.expectedLevel, name: localized(entry.levelName, locale) }) }}
          </span>
          <ProfileSourceBadge
            :scope="entry.source.scope"
            class="self-start"
          />
          <span
            v-for="other in entry.overridden"
            :key="other.profileId"
            class="text-xs text-muted"
          >
            {{ t('huvela.competencies.profiles.resolved.overrides', { scope: other.scope.label ?? t(`huvela.competencies.scopes.${other.scope.kind}`), level: other.expectedLevel }) }}
          </span>
        </li>
      </ul>
    </template>
  </HuvelaRegion>
</template>
