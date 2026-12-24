<script setup lang="ts">
/**
 * Acknowledges one finding of one day: a manager over a current report (`team`) or a time
 * specialist (`time`). For a day without marks the action is "no absence": it writes no Absence,
 * and it stops holding when the day's marks change. What is owed stays owed. A refusal (the finding
 * changed since it was shown) is said under the button.
 */
import { computed } from 'vue';
import { useAttendanceGapClassification } from './gap-classification';
import { useAcknowledge } from './queries';
import { type FindingView, NO_ABSENCE_FINDING } from './types';

const props = defineProps<{
  as: 'team' | 'time';
  relationshipId: string;
  date: string;
  finding: FindingView;
}>();
const emit = defineEmits<{ done: [] }>();

const { t } = useI18n();
const KEY = 'huvela.worktime.results';
const command = useAcknowledge(props.as);
const classify = useAttendanceGapClassification();
const isGap = computed(() => props.finding.kind === NO_ABSENCE_FINDING);
const label = computed(() => (props.finding.kind === NO_ABSENCE_FINDING ? t(`${KEY}.attention.no_absence`) : t(`${KEY}.attention.acknowledge`)));

async function acknowledge(decision: 'no_absence' | 'unjustified' = 'no_absence'): Promise<void> {
  if (isGap.value) {
    const done = await classify.run({ gapKey: `${props.relationshipId}:${props.date}`, relationshipId: props.relationshipId,
      date: props.date, revision: props.finding.fingerprint, decision, typeCode: null, note: null });
    if (done) emit('done');
    return;
  }
  const done = await command.run({
    relationshipId: props.relationshipId,
    items: [{ date: props.date, kind: props.finding.kind, anchor: props.finding.anchor, fingerprint: props.finding.fingerprint }],
  });
  if (done) emit('done');
}
</script>

<template>
  <div class="flex flex-col items-start gap-1">
    <UButton
      color="neutral"
      variant="outline"
      :icon="props.finding.kind === NO_ABSENCE_FINDING ? 'i-lucide-calendar-check' : 'i-lucide-check'"
      :label="label"
      :loading="command.pending || classify.pending"
      @click="acknowledge()"
    />
    <UButton
      v-if="isGap && props.as === 'team'"
      color="neutral"
      variant="outline"
      :label="t('huvela.time_off.handoffs.gaps.decisions.unjustified')"
      :disabled="classify.pending"
      @click="acknowledge('unjustified')"
    />
    <p
      v-if="command.message || classify.message"
      class="text-sm text-error"
      role="alert"
    >
      {{ command.message || classify.message }}
    </p>
  </div>
</template>
