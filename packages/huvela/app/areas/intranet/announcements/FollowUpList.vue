<script setup lang="ts">
/**
 * The Follow-up List of one confirmation-required announcement (ADR 0142 as amended): one
 * `SegmentedBar` of the states, and under it the names, by name, each with one state and, when a
 * Policy Document is linked, its Acceptance as a second labelled column. Choosing a segment (on the
 * bar, or from its legend by keyboard) lists the people of that state; choosing it again lists
 * everyone. States only: no date, no age, no order of opening, no overdue colouring, no export or
 * print. The heading says it is for follow-up and is not a conduct record. On a phone the bar stays
 * on top, its legend wraps, and the names are one column of large rows.
 */
import { computed, ref } from 'vue';
import { type Segment, SegmentedBar } from '../../../kernel/visual';
import { bylineName } from '../publications/labels';
import { SHOWN_LOOK, followUpNames, followUpSegments, isShownState, shownLabelKey, shownState } from './followup';
import type { AcceptanceState, FollowUpView } from './types';

const props = defineProps<{ view: FollowUpView }>();

const { t } = useI18n();
const chosen = ref<string | null>(null);

const segments = computed<Segment[]>(() => followUpSegments(props.view).map(item => ({
  key: item.key,
  label: t(shownLabelKey(item.key)),
  count: item.count,
  ...SHOWN_LOOK[item.key],
})));
const names = computed(() => followUpNames(props.view.people, chosen.value));
const listTitle = computed(() => (isShownState(chosen.value)
  ? t('huvela.intranet.announcements.follow_up.list_state', { state: t(shownLabelKey(chosen.value)) })
  : t('huvela.intranet.announcements.follow_up.list_all')));

const ACCEPTANCE_COLORS: Readonly<Record<AcceptanceState, 'info' | 'neutral'>> = {
  accepted: 'info',
  pending: 'neutral',
  not_required: 'neutral',
};
</script>

<template>
  <div class="flex flex-col gap-4">
    <UAlert
      icon="i-lucide-info"
      color="neutral"
      variant="subtle"
      :title="t('huvela.intranet.announcements.follow_up.purpose')"
      :description="view.detail ? t('huvela.intranet.announcements.follow_up.detail_on') : t('huvela.intranet.announcements.follow_up.detail_off')"
    />
    <p
      v-if="view.publication.expired"
      class="text-sm text-muted"
    >
      {{ t('huvela.intranet.announcements.follow_up.expired') }}
    </p>
    <SegmentedBar
      v-model:active="chosen"
      :segments="segments"
      :label="t('huvela.intranet.announcements.follow_up.bar_label')"
    />
    <section class="flex flex-col gap-3">
      <h3
        class="font-heading text-base font-medium text-highlighted"
        aria-live="polite"
      >
        {{ listTitle }}
      </h3>
      <p
        v-if="names.length === 0"
        class="text-sm text-muted"
      >
        {{ t('huvela.intranet.announcements.follow_up.nobody') }}
      </p>
      <ul
        v-else
        role="list"
        class="flex flex-col divide-y divide-default rounded-md border border-default bg-default"
      >
        <li
          v-for="person in names"
          :key="person.personId"
          class="flex min-h-16 flex-col justify-center gap-2 px-4 py-3 @3xl:flex-row @3xl:items-center @3xl:gap-3"
        >
          <span class="min-w-0 flex-1 font-medium text-highlighted">
            {{ bylineName(person.label, t) }}
          </span>
          <span class="flex flex-wrap items-center gap-2">
            <UBadge
              :label="t(shownLabelKey(shownState(person)))"
              color="neutral"
              variant="subtle"
            />
            <UBadge
              v-if="person.acceptance"
              :label="t(`huvela.intranet.announcements.follow_up.acceptance.${person.acceptance}`)"
              :color="ACCEPTANCE_COLORS[person.acceptance]"
              variant="outline"
            />
          </span>
        </li>
      </ul>
    </section>
  </div>
</template>
