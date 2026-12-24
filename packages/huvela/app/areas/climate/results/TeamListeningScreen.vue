<script setup lang="ts">
/**
 * My team › Listening (`/huvela/team/listening`): the results of the groups whose unit I head
 * today, in each Round shared with managers, newest first: the heatmap of my groups (against the
 * Organization once shared with everyone), the change since the previous Round, and the Drop
 * Signals of my groups. Only cells shown with their minimum; no comments, no individual answers,
 * and a former head keeps nothing.
 *
 * Phone: each Round is a block; its heatmap becomes a list of groups with their Theme values.
 */
import { HuvelaRegion } from '../../../kernel/screens';
import { useTimeFormat } from '../../../kernel/time';
import PlanFromRound from '../plans/PlanFromRound.vue';
import { localized } from '../surveys/model';
import ResultsGrid from './ResultsGrid.vue';
import { useTeamResults } from './queries';
import { useResultsText } from './text';

const { t, locale } = useI18n();
const format = useTimeFormat();
const text = useResultsText();
const rounds = useTeamResults();
</script>

<template>
  <HuvelaRegion
    :query="rounds"
    :empty="{ icon: 'i-lucide-message-circle-heart', title: t('huvela.climate.results.team.empty_title'), description: t('huvela.climate.results.team.empty_description') }"
  >
    <template #default="{ data }">
      <div class="flex flex-col gap-10">
        <p class="text-sm text-muted">
          {{ t('huvela.climate.results.team.intro') }}
        </p>
        <section
          v-for="round in data"
          :key="round.roundId"
          class="flex flex-col gap-4"
        >
          <ImansSectionHeader
            :title="localized(round.title, locale)"
            :description="round.closedAt ? t('huvela.climate.results.closed_on', { date: format.instant(round.closedAt) }) : ''"
            :level="2"
          />
          <UBadge
            class="self-start"
            color="neutral"
            variant="subtle"
            icon="i-lucide-share-2"
            :label="t(`huvela.climate.results.team.stage.${round.stage}`)"
          />
          <ul
            v-if="round.signals.length > 0"
            class="flex flex-col gap-2"
          >
            <li
              v-for="signal in round.signals"
              :key="signal.id"
              class="flex min-h-16 items-start gap-3 rounded-md border border-default p-4"
            >
              <UIcon
                name="i-lucide-trending-down"
                class="mt-1 size-5 shrink-0 text-muted"
                aria-hidden="true"
              />
              <span class="flex flex-col gap-1">
                <span class="font-medium text-highlighted">{{ t('huvela.climate.results.signals.worth_reviewing') }}</span>
                <span class="text-sm text-default">{{ t('huvela.climate.results.signals.line', {
                  group: text.groupText(signal.labels),
                  metric: text.themeName(signal.metric, round.themes),
                  previous: signal.previous,
                  current: signal.current,
                }) }}</span>
              </span>
            </li>
          </ul>
          <ResultsGrid
            :rows="round.rows"
            :themes="round.themes"
            :enps-asked="round.enpsAsked"
            mode="value"
            :caption="t('huvela.climate.results.grid.caption', { survey: localized(round.title, locale) })"
          />
          <PlanFromRound :round-id="round.roundId" />
          <p class="text-sm text-muted">
            {{ round.previous?.closedAt
              ? t('huvela.climate.results.compared_with', { date: format.instant(round.previous.closedAt) })
              : t('huvela.climate.results.no_previous') }}
          </p>
        </section>
      </div>
    </template>
  </HuvelaRegion>
</template>
