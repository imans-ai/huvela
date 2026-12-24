<script setup lang="ts">
import { HuvelaRegion, useHuvelaQuery } from '../../../kernel/screens';
import { useTimeFormat } from '../../../kernel/time';
import { CLIMATE_API } from '../surveys/queries';

interface ReleaseLink {
  readonly roundId: string;
  readonly closesAt: string;
  readonly triggerKey: 'people.hired' | 'journeys.exit';
}

const { t } = useI18n();
const format = useTimeFormat();
const releases = useHuvelaQuery<readonly ReleaseLink[]>(`${CLIMATE_API}/journey-releases`);
</script>

<template>
  <HuvelaRegion :query="releases">
    <template #default="{ data }">
      <section
        v-if="data.length"
        class="flex flex-col gap-3"
      >
        <ImansSectionHeader
          :title="t('huvela.climate.journeys.releases')"
          :level="2"
        />
        <ul class="flex flex-wrap gap-2">
          <li
            v-for="release in data"
            :key="release.roundId"
          >
            <UButton
              :to="`/huvela/climate/rounds/${release.roundId}/results`"
              :label="`${t(release.triggerKey === 'journeys.exit' ? 'huvela.climate.journeys.templates.exit.name' : 'huvela.climate.journeys.templates.onboarding.name')} · ${format.instant(release.closesAt)}`"
              variant="outline"
            />
          </li>
        </ul>
      </section>
    </template>
  </HuvelaRegion>
</template>
