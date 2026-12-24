<script setup lang="ts">
/**
 * The Rounds and pulse Series of a Survey, under its editor: each Round with its state, dates and
 * Survey Coverage, opening its page; "New Round" opens the wizard. A pulse Series asks the Survey
 * again at a cadence of at least 14 days; it can be paused.
 */
import { computed, ref } from 'vue';
import { type HuvelaQuery, HuvelaRegion, useHuvelaQuery } from '../../../kernel/screens';
import { useTimeFormat } from '../../../kernel/time';
import JourneySeriesPanel from '../journeys/JourneySeriesPanel.vue';
import type { SurveyView } from './model';
import { CLIMATE_API, useClimateCommand } from './queries';

const props = defineProps<{ survey: SurveyView; canManage: boolean }>();

interface RoundListItem {
  readonly id: string;
  readonly state: string;
  readonly identityMode: 'anonymous' | 'identified';
  readonly seriesId: string | null;
  readonly opensAt: string;
  readonly closesAt: string;
  readonly shareOn: string;
  readonly surveyRevision: number;
  readonly coverage: { readonly inScope: number; readonly reachable: number; readonly coverage: number | null; readonly representative: boolean } | null;
}

interface SeriesView {
  readonly id: string;
  readonly cadenceDays: number;
  readonly state: 'active' | 'paused';
  readonly version: number;
}

const { t } = useI18n();
const format = useTimeFormat();
const toast = useToast();
const rounds: HuvelaQuery<readonly RoundListItem[]> = useHuvelaQuery<readonly RoundListItem[]>(() => `${CLIMATE_API}/surveys/${props.survey.id}/rounds`, { isEmpty: rows => rows.length === 0 });
const series: HuvelaQuery<readonly SeriesView[]> = useHuvelaQuery<readonly SeriesView[]>(() => `${CLIMATE_API}/surveys/${props.survey.id}/series`);

const canRun = computed(() => props.canManage && props.survey.state === 'published' && !props.survey.suggestionBox);
const cadence = ref(91);
const saveSeries = useClimateCommand<{ surveyId: string; cadenceDays: number; seriesId?: string }, SeriesView>('POST', 'series');
const pausingId = ref('');
const pause = useClimateCommand<Record<string, never>, SeriesView>('POST', () => `series/${pausingId.value}/pause`);

async function onCreateSeries(): Promise<void> {
  const done = await saveSeries.run({ surveyId: props.survey.id, cadenceDays: cadence.value });
  if (!done) toast.add({ title: saveSeries.message ?? '', color: 'error' });
  await series.refresh();
}
async function onToggle(item: SeriesView): Promise<void> {
  if (item.state === 'active') {
    pausingId.value = item.id;
    const done = await pause.run({}, { expectedVersion: item.version });
    if (!done) toast.add({ title: pause.message ?? '', color: 'error' });
  }
  else {
    const done = await saveSeries.run({ seriesId: item.id, surveyId: props.survey.id, cadenceDays: item.cadenceDays }, { expectedVersion: item.version });
    if (!done) toast.add({ title: saveSeries.message ?? '', color: 'error' });
  }
  await series.refresh();
}
</script>

<template>
  <div class="flex flex-col gap-8">
    <section class="flex flex-col gap-3">
      <ImansSectionHeader
        :title="t('huvela.climate.rounds.list.title')"
        :description="t('huvela.climate.rounds.list.description')"
        :level="2"
      >
        <template #actions>
          <UButton
            v-if="canRun && survey.kind !== 'journey'"
            :label="t('huvela.climate.rounds.new')"
            icon="i-lucide-calendar-plus"
            color="primary"
            :to="`/huvela/climate/rounds/new?survey=${survey.id}`"
          />
        </template>
      </ImansSectionHeader>
      <HuvelaRegion
        :query="rounds"
        :empty="{ icon: 'i-lucide-calendar', title: t('huvela.climate.rounds.list.empty_title'), description: t('huvela.climate.rounds.list.empty_description') }"
      >
        <template #default="{ data: rows }">
          <ul class="flex flex-col gap-2">
            <li
              v-for="round in rows"
              :key="round.id"
            >
              <NuxtLink
                :to="`/huvela/climate/rounds/${round.id}`"
                class="flex min-h-16 flex-col gap-1 rounded-md border border-default p-4 hover:bg-elevated @3xl:flex-row @3xl:items-center @3xl:justify-between"
              >
                <span class="font-medium text-highlighted">
                  {{ t('huvela.climate.rounds.dates', { from: format.instant(round.opensAt), to: format.instant(round.closesAt) }) }}
                </span>
                <span class="flex flex-wrap items-center gap-2 text-sm text-muted">
                  <UBadge
                    :label="t(`huvela.climate.rounds.states.${round.state}`)"
                    color="neutral"
                    variant="subtle"
                  />
                  <span v-if="round.seriesId">{{ t('huvela.climate.rounds.of_series') }}</span>
                  <span v-if="round.coverage && round.coverage.coverage !== null">{{ t('huvela.climate.rounds.coverage_short', { percent: round.coverage.coverage }) }}</span>
                </span>
              </NuxtLink>
            </li>
          </ul>
        </template>
      </HuvelaRegion>
    </section>

    <JourneySeriesPanel
      v-if="survey.kind === 'journey'"
      :survey-id="survey.id"
      :template="survey.template"
      :can-manage="canRun"
    />
    <section
      v-else-if="survey.kind === 'pulse' || (series.data ?? []).length > 0"
      class="flex flex-col gap-3"
    >
      <ImansSectionHeader
        :title="t('huvela.climate.rounds.series.title')"
        :description="t('huvela.climate.rounds.series.description')"
        :level="2"
      />
      <ul class="flex flex-col gap-2">
        <li
          v-for="item in series.data ?? []"
          :key="item.id"
          class="flex min-h-16 flex-col gap-2 rounded-md border border-default p-4 @3xl:flex-row @3xl:items-center @3xl:justify-between"
        >
          <span>{{ t('huvela.climate.rounds.series.every', { count: item.cadenceDays }, item.cadenceDays) }} · {{ t(`huvela.climate.rounds.series.states.${item.state}`) }}</span>
          <UButton
            v-if="canManage"
            :label="item.state === 'active' ? t('huvela.climate.rounds.series.pause') : t('huvela.climate.rounds.series.resume')"
            color="neutral"
            variant="outline"
            :loading="pause.pending || saveSeries.pending"
            @click="onToggle(item)"
          />
        </li>
      </ul>
      <div
        v-if="canRun && (series.data ?? []).length === 0"
        class="flex flex-col gap-3 @3xl:flex-row @3xl:items-end"
      >
        <UFormField
          name="cadenceDays"
          :label="t('huvela.climate.rounds.series.cadence')"
          :description="t('huvela.climate.rounds.series.cadence_help')"
        >
          <UInputNumber
            v-model="cadence"
            :min="14"
            :max="366"
          />
        </UFormField>
        <UButton
          :label="t('huvela.climate.rounds.series.create')"
          color="neutral"
          variant="outline"
          :loading="saveSeries.pending"
          @click="onCreateSeries"
        />
      </div>
    </section>
  </div>
</template>
