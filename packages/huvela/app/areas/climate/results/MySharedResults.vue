<script setup lang="ts">
/**
 * For me › Listening, shared results: the surveys I was asked, still working here. Before a Round
 * is shared with everyone it says by when it was promised ("Results not shared yet (promised for
 * {date})" once the date passed); once shared, the Organization total: a bar per Theme with its
 * favourable share, eNPS, how many answered and Survey Coverage. No table, no group of mine below
 * its minimum, nothing about a person.
 *
 * Phone first: one column, rows at least `min-h-16`.
 */
import { HuvelaRegion } from '../../../kernel/screens';
import { useTimeFormat } from '../../../kernel/time';
import { localized } from '../surveys/model';
import { ENPS_COLUMN, type MetricView } from './model';
import { useMySharedResults } from './queries';
import { useResultsText } from './text';

const { t, locale } = useI18n();
const format = useTimeFormat();
const text = useResultsText();
const shared = useMySharedResults();

const valueOf = (metric: MetricView | undefined) => (metric?.state === 'value' ? metric.value : null);
</script>

<template>
  <section class="flex flex-col gap-3">
    <ImansSectionHeader
      :title="t('huvela.climate.results.mine.title')"
      :description="t('huvela.climate.results.mine.description')"
      :level="2"
    />
    <HuvelaRegion
      :query="shared"
      :empty="{ icon: 'i-lucide-chart-column', title: t('huvela.climate.results.mine.empty_title'), description: t('huvela.climate.results.mine.empty_description') }"
    >
      <template #default="{ data }">
        <ul class="flex flex-col gap-3">
          <li
            v-for="round in data"
            :key="round.roundId"
            class="flex min-h-16 flex-col gap-3 rounded-md border border-default p-4"
          >
            <span class="flex flex-col gap-1">
              <span class="font-medium text-highlighted">{{ localized(round.title, locale) }}</span>
              <span
                v-if="round.closedAt"
                class="text-sm text-muted"
              >{{ t('huvela.climate.results.closed_on', { date: format.instant(round.closedAt) }) }}</span>
            </span>
            <p
              v-if="!round.shared"
              class="text-sm text-default"
            >
              {{ round.late
                ? t('huvela.climate.results.mine.not_shared_late', { date: format.date(round.shareOn) })
                : t('huvela.climate.results.mine.not_shared', { date: format.date(round.shareOn) }) }}
            </p>
            <p
              v-else-if="round.insufficient || !round.total"
              class="text-sm text-default"
            >
              {{ t('huvela.climate.results.mine.insufficient') }}
            </p>
            <template v-else>
              <dl class="flex flex-col gap-3">
                <div
                  v-for="theme in round.themes"
                  :key="theme.code"
                  class="flex flex-col gap-1"
                >
                  <dt class="flex items-center justify-between gap-2 text-sm">
                    <span class="text-default">{{ text.themeName(theme.code, round.themes) }}</span>
                    <span class="font-medium text-highlighted">{{ text.metricText(round.total.themes[theme.code] ?? { state: 'not_asked' }) }}</span>
                  </dt>
                  <dd>
                    <UProgress
                      v-if="valueOf(round.total.themes[theme.code]) !== null"
                      :model-value="valueOf(round.total.themes[theme.code])"
                      :max="100"
                      :aria-label="text.themeName(theme.code, round.themes)"
                    />
                  </dd>
                </div>
              </dl>
              <p
                v-if="round.enpsAsked"
                class="text-sm text-default"
              >
                {{ text.themeName(ENPS_COLUMN, round.themes) }}: {{ text.metricText(round.total.enps) }}
              </p>
              <p class="text-sm text-muted">
                {{ text.answeredText(round.total.answered) }}<template v-if="round.total.participation !== null">
                  ({{ t('huvela.climate.results.participation', { percent: round.total.participation }) }})
                </template>
                <template v-if="round.total.coverage">
                  · {{ t('huvela.climate.results.coverage', { reachable: round.total.coverage.reachable, inScope: round.total.coverage.inScope }) }}
                </template>
              </p>
              <section
                v-if="round.reportingGroup"
                class="flex flex-col gap-2 border-t border-default pt-3"
              >
                <ImansSectionHeader
                  :title="t('huvela.climate.results.mine.reporting_group')"
                  :description="round.reportingGroup.state === 'shown' ? text.groupText(round.reportingGroup.labels) : undefined"
                  :level="3"
                />
                <p
                  v-if="round.reportingGroup.state === 'hidden'"
                  class="text-sm text-muted"
                >
                  {{ t('huvela.climate.results.mine.reporting_group_hidden') }}
                </p>
                <dl
                  v-else
                  class="flex flex-col"
                >
                  <div
                    v-for="theme in round.themes"
                    :key="theme.code"
                    class="flex min-h-16 flex-wrap items-center justify-between gap-2 text-sm"
                  >
                    <dt>{{ text.themeName(theme.code, round.themes) }}</dt>
                    <dd class="font-medium text-highlighted">
                      {{ round.reportingGroup.themes[theme.code] == null
                        ? t('huvela.climate.results.mine.reporting_group_hidden')
                        : t('huvela.climate.results.metric.value', { value: round.reportingGroup.themes[theme.code] }) }}
                    </dd>
                  </div>
                </dl>
              </section>
            </template>
          </li>
        </ul>
      </template>
    </HuvelaRegion>
  </section>
</template>
