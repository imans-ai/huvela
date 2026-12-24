<script setup lang="ts">
/**
 * A Round's results (`/huvela/climate/rounds/[id]/results`): only the sealed Release, only the
 * cells the viewer may read. From the top: the Survey and its dates; the sharing track (owners,
 * leadership, managers, everyone) against the date promised in the invitation, with the next stage
 * one confirmed action away for the listening owner; the Drop Signals, worded "a change worth
 * reviewing"; the heatmap of the chosen breakdown with a toggle to the difference from the
 * Organization total; the trend over the Series; the total's questions. No explorer and no free
 * cross-tabulation: the breakdowns are the Round's frozen views. A hidden cell is a state, never
 * zero; a whole view may read "insufficient".
 *
 * Phone: one column; the heatmap becomes a list of groups with their Theme values and the sharing
 * track turns vertical (both by their primitives).
 */
import { computed, ref } from 'vue';
import { HuvelaRegion } from '../../../kernel/screens';
import { useTimeFormat } from '../../../kernel/time';
import { StageTrack, useStageTrackCopy } from '../../../kernel/visual';
import { ReleasedComments } from '../comments';
import PlanFromRound from '../plans/PlanFromRound.vue';
import { localized } from '../surveys/model';
import { type RoundResultsView, type SharingStage, nextStage, sharingTrack } from './model';
import { useAdvanceSharing, useExportResults, useRoundResults } from './queries';
import ResultsGrid from './ResultsGrid.vue';
import ResultsTrend from './ResultsTrend.vue';
import { useResultsText } from './text';

const props = defineProps<{ roundId: string }>();

const { t, locale } = useI18n();
const format = useTimeFormat();
const toast = useToast();
const confirm = useImansConfirm();
const text = useResultsText();
const view = ref<string | null>(null);
const mode = ref<'value' | 'difference'>('value');
const results = useRoundResults(() => props.roundId, view);
const advance = useAdvanceSharing(() => props.roundId);
const exporting = useExportResults(() => props.roundId);
const copy = useStageTrackCopy(() => t('huvela.climate.results.sharing.title'));

const stageLabel = (stage: SharingStage) => t(`huvela.climate.results.sharing.stages.${stage}`);
const stages = (data: RoundResultsView) => sharingTrack(data.sharing, { label: stageLabel, reached: t('huvela.climate.results.sharing.reached') });
const viewItems = (data: RoundResultsView) => data.views.filter(entry => entry.readable).map(entry => ({
  value: entry.key,
  label: entry.key === 'total' ? t('huvela.climate.results.views.total') : entry.groupBy.map(code => t(`huvela.climate.rounds.dimensions.${code}`)).join(' › '),
}));
const hasTotal = (data: RoundResultsView) => data.rows.some(row => row.depth === 0);

async function onAdvance(data: RoundResultsView): Promise<void> {
  const next = nextStage(data.sharing.stage);
  if (!next) return;
  const ok = await confirm({
    title: t('huvela.climate.results.sharing.confirm_title', { stage: stageLabel(next) }),
    description: t(`huvela.climate.results.sharing.confirm.${next}`),
    confirmLabel: t('huvela.climate.results.sharing.share'),
  });
  if (!ok) return;
  const done = await advance.run({ stage: next }, { expectedVersion: data.sharing.version });
  if (!done) {
    toast.add({ title: advance.message ?? '', color: 'error' });
    return;
  }
  toast.add({ title: t('huvela.climate.results.sharing.shared', { stage: stageLabel(next) }), color: 'success' });
  await results.refresh();
}

async function onExport(): Promise<void> {
  const file = await exporting.run({});
  if (!file) {
    toast.add({ title: exporting.message ?? '', color: 'error' });
    return;
  }
  const url = URL.createObjectURL(new Blob([file.content], { type: file.contentType }));
  const link = document.createElement('a');
  link.href = url;
  link.download = file.fileName;
  link.click();
  URL.revokeObjectURL(url);
}

const nextLabel = computed(() => {
  const next = results.data ? nextStage(results.data.sharing.stage) : null;
  return next ? t('huvela.climate.results.sharing.share_with', { stage: stageLabel(next) }) : '';
});
</script>

<template>
  <div class="flex flex-col gap-4">
    <UAlert
      v-if="results.status === 'no-access' && results.message"
      color="neutral"
      variant="subtle"
      icon="i-lucide-lock-keyhole"
      :description="results.message"
    />
    <HuvelaRegion
      :query="results"
      :not-found="{ icon: 'i-lucide-calendar-x', title: t('huvela.climate.results.not_found.title'), description: t('huvela.climate.results.not_found.description'), actionLabel: t('huvela.climate.results.back'), actionTo: `/huvela/climate/rounds/${roundId}` }"
    >
      <template #default="{ data }">
        <div class="flex flex-col gap-8">
          <div class="flex flex-col gap-3 @3xl:flex-row @3xl:items-start @3xl:justify-between">
            <div class="flex flex-col gap-1">
              <NuxtLink
                :to="`/huvela/climate/rounds/${data.roundId}`"
                class="font-heading text-lg font-medium text-highlighted hover:underline"
              >
                {{ localized(data.title, locale) }}
              </NuxtLink>
              <p class="text-sm text-muted">
                {{ data.closedAt ? t('huvela.climate.results.closed_on', { date: format.instant(data.closedAt) }) : '' }}
                <template v-if="data.coverage">
                  · {{ t('huvela.climate.results.coverage', { reachable: data.coverage.reachable, inScope: data.coverage.inScope }) }}
                </template>
                <template v-if="data.answered">
                  · {{ text.answeredText(data.answered) }}<template v-if="data.participation !== null">
                    ({{ t('huvela.climate.results.participation', { percent: data.participation }) }})
                  </template>
                </template>
              </p>
            </div>
            <div class="flex flex-wrap gap-2 print:hidden">
              <UButton
                v-if="data.canExport"
                :label="t('huvela.climate.results.export')"
                icon="i-lucide-download"
                color="neutral"
                variant="outline"
                :loading="exporting.pending"
                @click="onExport"
              />
              <UButton
                v-if="data.canAdvance"
                :label="nextLabel"
                icon="i-lucide-share-2"
                color="primary"
                :loading="advance.pending"
                @click="onAdvance(data)"
              />
            </div>
          </div>

          <section class="flex flex-col gap-3">
            <ImansSectionHeader
              :title="t('huvela.climate.results.sharing.title')"
              :description="t('huvela.climate.results.sharing.description', { date: format.date(data.sharing.shareOn) })"
              :level="2"
            />
            <StageTrack
              :stages="stages(data)"
              :copy="copy"
              compact
            />
            <UAlert
              v-if="data.sharing.late"
              color="warning"
              variant="subtle"
              icon="i-lucide-calendar-clock"
              :description="t('huvela.climate.results.sharing.late', { date: format.date(data.sharing.shareOn) })"
            />
          </section>

          <UAlert
            v-if="data.outcome === 'insufficient'"
            color="neutral"
            variant="subtle"
            icon="i-lucide-eye-off"
            :title="t('huvela.climate.results.insufficient.title')"
            :description="t(`huvela.climate.results.insufficient.${data.insufficient ?? 'below_minimum'}`, { minimum: data.minimum ?? 5 })"
          />
          <ReleasedComments
            v-if="data.outcome === 'released' && data.views.some(entry => entry.key === 'total' && entry.readable)"
            :round-id="roundId"
          />

          <template v-if="data.outcome === 'released'">
            <PlanFromRound :round-id="roundId" />
            <section
              v-if="data.signals.length > 0"
              class="flex flex-col gap-3"
            >
              <ImansSectionHeader
                :title="t('huvela.climate.results.signals.title')"
                :description="t('huvela.climate.results.signals.description')"
                :level="2"
              />
              <ul class="flex flex-col gap-2">
                <li
                  v-for="signal in data.signals"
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
                      metric: text.themeName(signal.metric, data.themes),
                      previous: signal.previous,
                      current: signal.current,
                    }) }}</span>
                  </span>
                </li>
              </ul>
            </section>

            <section class="flex flex-col gap-3">
              <ImansSectionHeader
                :title="t('huvela.climate.results.grid.title')"
                :description="t('huvela.climate.results.grid.description')"
                :level="2"
              />
              <div class="flex flex-col gap-3 @3xl:flex-row @3xl:items-end @3xl:justify-between print:hidden">
                <UFormField
                  :label="t('huvela.climate.results.views.label')"
                  class="max-w-sm"
                >
                  <USelect
                    :model-value="data.view"
                    :items="viewItems(data)"
                    class="w-full"
                    @update:model-value="view = String($event)"
                  />
                </UFormField>
                <div
                  class="flex gap-2"
                  role="group"
                  :aria-label="t('huvela.climate.results.mode.label')"
                >
                  <UButton
                    :label="t('huvela.climate.results.mode.value')"
                    :color="mode === 'value' ? 'primary' : 'neutral'"
                    :variant="mode === 'value' ? 'solid' : 'outline'"
                    :aria-pressed="mode === 'value'"
                    @click="mode = 'value'"
                  />
                  <UButton
                    :label="t('huvela.climate.results.mode.difference')"
                    :color="mode === 'difference' ? 'primary' : 'neutral'"
                    :variant="mode === 'difference' ? 'solid' : 'outline'"
                    :aria-pressed="mode === 'difference'"
                    :disabled="!hasTotal(data)"
                    @click="mode = 'difference'"
                  />
                </div>
              </div>
              <UAlert
                v-if="data.viewOutcome === 'insufficient'"
                color="neutral"
                variant="subtle"
                icon="i-lucide-eye-off"
                :description="t('huvela.climate.results.view_insufficient')"
              />
              <ResultsGrid
                v-else
                :rows="data.rows"
                :themes="data.themes"
                :enps-asked="data.enpsAsked"
                :mode="mode"
                :caption="t('huvela.climate.results.grid.caption', { survey: localized(data.title, locale) })"
              />
              <p class="text-sm text-muted">
                {{ data.previous?.closedAt
                  ? t('huvela.climate.results.compared_with', { date: format.instant(data.previous.closedAt) })
                  : t('huvela.climate.results.no_previous') }}
              </p>
            </section>

            <ResultsTrend
              v-if="data.seriesId"
              :series-id="data.seriesId"
            />

            <section
              v-if="data.items.length > 0"
              class="flex flex-col gap-3"
            >
              <ImansSectionHeader
                :title="t('huvela.climate.results.items.title')"
                :description="t('huvela.climate.results.items.description')"
                :level="2"
              />
              <ul class="flex flex-col gap-2">
                <li
                  v-for="item in data.items"
                  :key="item.id"
                  class="flex flex-col gap-1 rounded-md border border-default p-4 @3xl:flex-row @3xl:items-center @3xl:justify-between"
                >
                  <span class="text-default">{{ localized(item.text, locale) }}</span>
                  <span
                    v-if="item.decision === 'hidden'"
                    class="text-sm text-muted"
                  >{{ t('huvela.climate.results.metric.hidden', { minimum: 10 }) }}</span>
                  <span
                    v-else
                    class="text-sm text-muted"
                  >{{ item.bands.map(band => t('huvela.climate.results.band_share', { band: t(`huvela.climate.results.bands.${band.value}`), percent: band.percent })).join(' · ') }}</span>
                </li>
              </ul>
            </section>
          </template>
        </div>
      </template>
    </HuvelaRegion>
  </div>
</template>
