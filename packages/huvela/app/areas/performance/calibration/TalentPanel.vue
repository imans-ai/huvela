<script setup lang="ts">
import { HuvelaRegion } from '../../../kernel/screens';
import TalentMatrix from './TalentMatrix.vue';
import { useTalentMatrix } from './queries';

const props = defineProps<{ personId?: string; sessionId?: string; cycleId?: string }>();
const { t } = useI18n();
const matrix = useTalentMatrix(() => ({ personId: props.personId, sessionId: props.sessionId, cycleId: props.cycleId }));
</script>

<template>
  <HuvelaRegion
    :query="matrix"
    :empty="{ icon: 'i-lucide-grid-3x3', title: t('huvela.performance.calibration.no_placements') }"
  >
    <template #default="{ data }">
      <TalentMatrix
        v-for="item in data"
        :key="item.id"
        :matrix="item"
      />
    </template>
  </HuvelaRegion>
</template>
