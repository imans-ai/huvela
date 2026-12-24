<script setup lang="ts">
/**
 * My team › Team journeys ("Pages and navigation" `/huvela/team/journeys`): the released
 * onboardings, offboardings and moves of my reports, with the Phase each is in, progress and
 * overdue Tasks by Journey Role, each opening the report's Journey page. My own Tasks are in the
 * Inbox; a proposed or undisclosed Journey is never shown here.
 */
import { HuvelaRegion } from '../../../kernel/screens';
import { useTimeFormat } from '../../../kernel/time';
import { useTeamJourneys } from './queries';
import type { JourneyCard } from './types';

const { t } = useI18n();
const format = useTimeFormat();
const team = useTeamJourneys();
const phaseTitle = (card: JourneyCard) => (card.phase ? (card.phase.titleKey ? t(card.phase.titleKey) : card.phase.title) : '');
</script>

<template>
  <HuvelaRegion
    :query="team"
    :empty="{ icon: 'i-lucide-route', title: t('huvela.journeys.engine.team.empty_title'), description: t('huvela.journeys.engine.team.empty_description') }"
  >
    <template #default="{ data: cards }">
      <ul
        role="list"
        class="flex flex-col divide-y divide-default"
      >
        <li
          v-for="card in cards"
          :key="card.id"
        >
          <NuxtLink
            :to="`/huvela/team/journeys/${card.id}`"
            class="flex min-h-16 flex-col gap-1 py-3"
          >
            <span class="font-medium text-highlighted">{{ card.personName ?? t('huvela.journeys.engine.hidden_name') }}</span>
            <span class="text-sm text-muted">
              {{ t(`huvela.journeys.engine.kinds.${card.kind}`) }}
              <template v-if="card.referenceDate">
                · {{ t(`huvela.journeys.engine.board.reference.${card.kind}`, { date: format.date(card.referenceDate) }) }}
              </template>
              <template v-if="card.phase">
                · {{ phaseTitle(card) }}
              </template>
              · {{ t('huvela.journeys.engine.progress', { done: card.progress.done, total: card.progress.total }) }}
            </span>
            <span
              v-if="card.progress.overdue > 0"
              class="text-sm text-warning"
            >{{ t('huvela.journeys.engine.team.overdue', { count: card.progress.overdue }, card.progress.overdue) }}</span>
          </NuxtLink>
        </li>
      </ul>
    </template>
  </HuvelaRegion>
</template>
