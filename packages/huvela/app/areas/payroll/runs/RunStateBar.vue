<script setup lang="ts">
/**
 * Where a run stands, as a stage track (horizontal from `@3xl`, vertical on a phone): the ten steps
 * of a run, each with its own state and the responsibility fact under it (who prepared, approved,
 * processed, transmitted or paid, or "not recorded in Huvela"). Publication and payment are facts of
 * their own, never states: "closed" never says "paid". The track's list is its own text twin.
 */
import { computed } from 'vue';
import { StageTrack, useStageTrackCopy } from '../../../kernel/visual';
import { runTrack } from './stages';
import type { RunRow } from './types';

const props = withDefaults(defineProps<{ run: RunRow; findings?: number | null; packageReady?: boolean; compact?: boolean }>(), { findings: undefined, packageReady: false, compact: false });
const { t } = useI18n();
const copy = useStageTrackCopy(() => t('huvela.payroll.runs.track.title'));
const today = new Date().toISOString().slice(0, 10);
const stages = computed(() => runTrack({
  run: props.run,
  ...(props.findings === undefined ? {} : { findings: props.findings }),
  packageReady: props.packageReady,
  today,
}, (key, values) => (values ? t(key, values) : t(key))));
</script>

<template>
  <div class="flex flex-col gap-3">
    <UBadge
      v-if="run.state === 'cancelled'"
      color="error"
      variant="subtle"
      icon="i-lucide-ban"
      :label="t('huvela.payroll.runs.states.cancelled')"
    />
    <StageTrack
      :stages="stages"
      :copy="copy"
      :compact="compact"
    />
  </div>
</template>
