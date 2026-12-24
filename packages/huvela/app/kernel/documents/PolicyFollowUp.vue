<script setup lang="ts">
/**
 * The HR follow-up of a Policy Document: one `SegmentedBar` per published version, newest first
 * (accepted, pending, no sign-in, kiosk only, not applicable), counted over the whole member list;
 * choosing a segment, on the bar or from its legend by keyboard, lists the people of that state
 * below, and choosing it again lists everyone of that version. Names stop at the reader's access:
 * the members outside it are one placeholder row with how many they are and why. On a superseded
 * version "pending" reads as "not accepted". The legend is the bar's twin and prints every count;
 * on a phone it wraps and the list stays one column. Nothing here writes.
 */
import { computed, ref } from 'vue';
import { useTimeFormat } from '../time';
import { type Segment, SegmentedBar } from '../visual';
import {
  FOLLOW_UP_LOOK, FOLLOW_UP_STATES, type FollowUpState, type PolicyStatus, type PolicyVersionFollowUp, followUpLabelKey, followUpRows, followUpStateOf,
} from './acceptance';

const props = defineProps<{ status: PolicyStatus }>();

const { t } = useI18n();
const format = useTimeFormat();

const STATE_COLORS: Readonly<Record<FollowUpState, 'success' | 'warning' | 'error' | 'info' | 'neutral'>> = {
  accepted: 'success',
  pending: 'warning',
  no_sign_in: 'error',
  kiosk_only: 'info',
  not_applicable: 'neutral',
};

const chosen = ref<{ versionId: string; state: FollowUpState | null } | null>(null);

const selected = computed<PolicyVersionFollowUp | null>(() => {
  const versions = props.status.versions;
  return versions.find(version => version.versionId === chosen.value?.versionId) ?? versions[0] ?? null;
});
const selectedState = computed<FollowUpState | null>(() => (chosen.value && chosen.value.versionId === selected.value?.versionId ? chosen.value.state : null));
const rows = computed(() => (selected.value ? followUpRows(selected.value, selectedState.value) : { people: [], hidden: 0 }));

const label = (state: FollowUpState, version: PolicyVersionFollowUp) => t(followUpLabelKey(state, version.current));
/** A state's label on the version whose people are listed. */
const listedLabel = (state: FollowUpState) => t(followUpLabelKey(state, selected.value?.current ?? true));

function segmentsOf(version: PolicyVersionFollowUp): Segment[] {
  return FOLLOW_UP_STATES.map(state => ({ key: state, label: label(state, version), count: version.counts[state], ...FOLLOW_UP_LOOK[state] }));
}

const activeOf = (version: PolicyVersionFollowUp) => (chosen.value?.versionId === version.versionId ? chosen.value.state : null);

function choose(version: PolicyVersionFollowUp, key: string | null) {
  chosen.value = { versionId: version.versionId, state: followUpStateOf(key) };
}

const versionTitle = (version: PolicyVersionFollowUp) => t(version.current ? 'huvela.acceptance.follow_up.version_current' : 'huvela.acceptance.follow_up.version_earlier', {
  number: version.number,
  date: version.issuedAt ? format.instant(version.issuedAt) : '—',
});

const listTitle = computed(() => {
  const version = selected.value;
  if (!version) return '';
  const state = selectedState.value;
  return state === null
    ? t('huvela.acceptance.follow_up.list_all', { number: version.number })
    : t('huvela.acceptance.follow_up.list_state', { number: version.number, state: label(state, version) });
});
</script>

<template>
  <div class="flex flex-col gap-6">
    <p
      v-if="status.versions.length === 0"
      class="text-sm text-muted"
    >
      {{ t('huvela.acceptance.follow_up.no_versions') }}
    </p>
    <section
      v-for="version in status.versions"
      :key="version.versionId"
      class="flex flex-col gap-3"
      :aria-label="versionTitle(version)"
    >
      <div class="flex flex-wrap items-center gap-2">
        <h3 class="font-heading text-base font-medium text-highlighted">
          {{ versionTitle(version) }}
        </h3>
        <UBadge
          :label="t(version.current ? 'huvela.acceptance.follow_up.in_force' : 'huvela.acceptance.follow_up.superseded')"
          :color="version.current ? 'info' : 'neutral'"
          variant="subtle"
        />
      </div>
      <SegmentedBar
        :active="activeOf(version)"
        :segments="segmentsOf(version)"
        :label="t('huvela.acceptance.follow_up.bar_label', { number: version.number })"
        @update:active="(key) => choose(version, key)"
      />
    </section>
    <section
      v-if="selected"
      class="flex flex-col gap-3"
    >
      <h3
        class="font-heading text-base font-medium text-highlighted"
        aria-live="polite"
      >
        {{ listTitle }}
      </h3>
      <p
        v-if="rows.people.length === 0 && rows.hidden === 0"
        class="text-sm text-muted"
      >
        {{ t('huvela.acceptance.follow_up.nobody') }}
      </p>
      <ul
        v-else
        role="list"
        class="flex flex-col divide-y divide-default rounded-md border border-default bg-default"
      >
        <li
          v-for="person in rows.people"
          :key="person.personId"
          class="flex min-h-16 flex-col justify-center gap-1 px-4 py-3 @3xl:flex-row @3xl:items-center @3xl:gap-3"
        >
          <span class="min-w-0 flex-1 font-medium text-highlighted">
            {{ person.name ?? t('huvela.acceptance.policy.unnamed') }}
          </span>
          <span
            v-if="person.acceptedAt"
            class="text-sm text-muted"
          >
            {{ t('huvela.acceptance.follow_up.accepted_at', { date: format.instant(person.acceptedAt) }) }}
          </span>
          <UBadge
            :label="listedLabel(person.state)"
            :color="STATE_COLORS[person.state]"
            variant="subtle"
            class="self-start @3xl:self-center"
          />
        </li>
        <li
          v-if="rows.hidden > 0"
          class="flex min-h-16 items-center gap-3 px-4 py-3 text-sm text-muted"
        >
          <UIcon
            name="i-lucide-eye-off"
            class="size-5 shrink-0"
            aria-hidden="true"
          />
          <span>{{ t('huvela.acceptance.follow_up.hidden', rows.hidden) }}</span>
        </li>
      </ul>
    </section>
  </div>
</template>
