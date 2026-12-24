<script setup lang="ts">
/**
 * The onboarding of one Journey as the viewer may see it: its markers on a day ruler (the start,
 * each Check-in, each trial term's end) with the lists beneath as the twin (a phone reads only the
 * lists), the Buddy, the First-day Brief, the Check-ins and the Trial Reviews. The newcomer reads
 * the released brief and writes their Check-in notes; the manager fills the brief, chooses the
 * Buddy, holds Check-ins and recommends a trial outcome; the buddy reads the brief; HR reads what
 * its Grant carries. A Check-in has no score; nothing here changes a fact.
 */
import { computed, ref } from 'vue';
import { HuvelaRegion } from '../../../kernel/screens';
import { useTimeFormat } from '../../../kernel/time';
import { type Lane, LaneTimeline, useLaneTimelineCopy } from '../../../kernel/visual';
import BriefCard from './BriefCard.vue';
import BuddyForm from './BuddyForm.vue';
import CheckInPanel from './CheckInPanel.vue';
import { useOnboarding } from './queries';
import { addDays, onboardingMarkers } from './shapes';
import TrialReviewCard from './TrialReviewCard.vue';
import type { OnboardingView } from './types';

const props = defineProps<{ journeyId: string }>();
const emit = defineEmits<{ changed: [] }>();

const { t } = useI18n();
const format = useTimeFormat();
const laneCopy = useLaneTimelineCopy(() => t('huvela.journeys.onboarding.ruler'));
const query = useOnboarding(() => props.journeyId);
const buddyOpen = ref(false);

const markers = computed(() => (query.data ? onboardingMarkers(query.data) : null));
const lanes = computed<Lane[]>(() => {
  const value = markers.value;
  if (!value) return [];
  const rows: Lane[] = [{
    id: 'check-ins',
    label: t('huvela.journeys.onboarding.check_ins.title'),
    segments: [],
    markers: value.checkIns.map(marker => ({
      id: marker.id,
      on: marker.on,
      label: t('huvela.journeys.onboarding.check_ins.milestone', { days: marker.milestone }),
      details: [
        marker.state ? t(`huvela.journeys.onboarding.check_in_states.${marker.state}`) : t('huvela.journeys.onboarding.hidden'),
        ...(marker.overdue ? [t('huvela.journeys.onboarding.check_ins.overdue')] : []),
      ],
    })),
  }];
  if (value.trialTerms.length > 0) {
    rows.push({
      id: 'trial',
      label: t('huvela.journeys.onboarding.trial.title'),
      segments: [],
      markers: value.trialTerms.map(marker => ({
        id: marker.id,
        on: marker.on,
        label: t('huvela.journeys.onboarding.trial.term_end', { sequence: marker.sequence }),
        details: [t(`huvela.journeys.onboarding.trial_states.${marker.state}`)],
      })),
    });
  }
  return rows;
});
const bands = computed(() => (markers.value?.start
  ? [{ id: 'start', from: markers.value.start, to: addDays(markers.value.start, 1), label: t('huvela.journeys.onboarding.start_date') }]
  : []));

const roleLabel = (view: OnboardingView) => t(`huvela.journeys.onboarding.as.${view.as}`);

async function changed(): Promise<void> {
  await query.refresh();
  emit('changed');
}
</script>

<template>
  <HuvelaRegion
    :query="query"
    :not-found="{ title: t('huvela.journeys.onboarding.not_found_title'), description: t('huvela.journeys.onboarding.not_found_description') }"
  >
    <template #default="{ data }">
      <div class="flex flex-col gap-6">
        <section class="flex flex-col gap-2">
          <div class="flex flex-wrap items-center gap-2">
            <UBadge
              :label="roleLabel(data)"
              color="neutral"
              variant="outline"
            />
            <span
              v-if="data.startDate"
              class="text-sm text-muted"
            >{{ t('huvela.journeys.onboarding.starts_on', { date: format.date(data.startDate) }) }}</span>
          </div>
        </section>

        <section
          v-if="markers?.range && lanes.length > 0"
          class="hidden flex-col gap-2 @3xl:flex"
        >
          <ImansSectionHeader :title="t('huvela.journeys.onboarding.ruler')" />
          <LaneTimeline
            :lanes="lanes"
            :bands="bands"
            scale="week"
            :range="markers.range"
            :copy="laneCopy"
          />
        </section>

        <section class="flex flex-col gap-3">
          <ImansSectionHeader
            :title="t('huvela.journeys.onboarding.buddy.title')"
            :description="t('huvela.journeys.onboarding.buddy.description')"
          />
          <p class="text-sm text-highlighted">
            {{ data.buddy ? (data.buddy.name ?? t('huvela.journeys.onboarding.hidden')) : t('huvela.journeys.onboarding.buddy.none') }}
          </p>
          <div
            v-if="data.may.chooseBuddy"
            class="flex flex-wrap gap-2"
          >
            <UButton
              :label="data.buddy ? t('huvela.journeys.onboarding.buddy.change') : t('huvela.journeys.onboarding.buddy.choose')"
              icon="i-lucide-user-round-plus"
              color="neutral"
              variant="outline"
              @click="buddyOpen = true"
            />
          </div>
          <BuddyForm
            v-model:open="buddyOpen"
            :onboarding="data"
            @saved="changed"
          />
        </section>

        <BriefCard
          :onboarding="data"
          @changed="changed"
        />

        <CheckInPanel
          v-if="data.checkIns !== null"
          :onboarding="data"
          @changed="changed"
        />

        <TrialReviewCard
          v-if="data.trialReviews !== null"
          :reviews="data.trialReviews"
          :may-recommend="data.may.recommend"
          @changed="changed"
        />
      </div>
    </template>
  </HuvelaRegion>
</template>
