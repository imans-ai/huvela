<script setup lang="ts">
/**
 * Person Record tab "Journeys": the Journeys of the Person's relationships, newest first, each with
 * its kind, state, Phase and progress, opening the Journey. Listed for a viewer with
 * `huvela.journeys.view`; the server reads under their Grant.
 */
import { HuvelaRegion } from '../../../kernel/screens';
import { useTimeFormat } from '../../../kernel/time';
import type { PersonRecord } from '../../people';
import { useJourneysOf } from './queries';

const props = defineProps<{ record: PersonRecord }>();
const { t } = useI18n();
const format = useTimeFormat();
const journeys = useJourneysOf(() => props.record.person.id);
</script>

<template>
  <section class="flex flex-col gap-2">
    <ImansSectionHeader :title="t('huvela.journeys.engine.tab.title')" />
    <HuvelaRegion
      :query="journeys"
      :empty="{ icon: 'i-lucide-route', title: t('huvela.journeys.engine.tab.empty_title'), description: t('huvela.journeys.engine.tab.empty_description') }"
    >
      <template #default="{ data: rows }">
        <ul
          role="list"
          class="flex flex-col divide-y divide-default"
        >
          <li
            v-for="row in rows"
            :key="row.id"
          >
            <NuxtLink
              :to="row.link"
              class="flex min-h-16 flex-col gap-1 py-3 hover:underline"
            >
              <span class="font-medium text-highlighted">{{ t(`huvela.journeys.engine.kinds.${row.kind}`) }} · {{ t(`huvela.journeys.engine.states.${row.state}`) }}</span>
              <span class="text-sm text-muted">
                <template v-if="row.referenceDate">{{ t(`huvela.journeys.engine.board.reference.${row.kind}`, { date: format.date(row.referenceDate) }) }} · </template>
                {{ t('huvela.journeys.engine.progress', { done: row.progress.done, total: row.progress.total }) }}
              </span>
            </NuxtLink>
          </li>
        </ul>
      </template>
    </HuvelaRegion>
  </section>
</template>
