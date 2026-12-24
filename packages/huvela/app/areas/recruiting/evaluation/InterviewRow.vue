<script setup lang="ts">
import { computed, ref } from 'vue';
import { type MyInterview, useInterviewActions } from './queries';

const props = defineProps<{ interview: MyInterview }>();
const emit = defineEmits<{ changed: [] }>();
const { t, locale } = useI18n();
const key = 'huvela.recruiting.evaluation';
const { download, outcome } = useInterviewActions(() => props.interview.id);
const calendarError = ref(false);
const time = computed(() => new Intl.DateTimeFormat(locale.value, {
  timeZone: props.interview.timeZone, year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: 'numeric', timeZoneName: 'short',
}).format(new Date(props.interview.startsAt)));

async function calendar() {
  calendarError.value = false;
  try {
    await download();
  }
  catch {
    calendarError.value = true;
  }
}

async function record(noShowParty?: 'candidate' | 'interviewer') {
  if (await outcome.run({ outcome: noShowParty ? 'no_show' : 'held', noShowParty }, { expectedVersion: props.interview.version })) emit('changed');
}
</script>

<template>
  <div class="flex min-h-16 flex-col gap-2 py-3">
    <p class="font-medium text-highlighted">
      {{ interview.candidate.name ?? t(`${key}.candidate`, { number: interview.candidate.number }) }} · {{ interview.candidate.opening.title }}
    </p>
    <p class="text-sm text-muted">
      {{ time }} · {{ t(`${key}.interviewStates.${interview.state}`) }} · {{ t(`${key}.modes.${interview.mode}`) }}
    </p>
    <p v-if="interview.place">
      {{ interview.place }}
    </p>
    <div class="flex flex-wrap gap-2">
      <UButton
        v-if="interview.link && interview.state === 'scheduled'"
        :to="interview.link"
        target="_blank"
        rel="noopener noreferrer"
        :label="t(`${key}.join`)"
      />
      <UButton
        variant="outline"
        icon="i-lucide-calendar-arrow-down"
        :label="t(`${key}.calendar`)"
        @click="calendar"
      />
      <template v-if="interview.awaitsOutcome">
        <UButton
          variant="outline"
          :disabled="outcome.pending"
          :label="t(`${key}.interviewStates.held`)"
          @click="record()"
        />
        <UButton
          variant="outline"
          :disabled="outcome.pending"
          :label="t(`${key}.candidateAbsent`)"
          @click="record('candidate')"
        />
        <UButton
          variant="outline"
          :disabled="outcome.pending"
          :label="t(`${key}.interviewerAbsent`)"
          @click="record('interviewer')"
        />
      </template>
    </div>
    <ImansFormError :message="calendarError ? t(`${key}.calendarError`) : outcome.message" />
  </div>
</template>
