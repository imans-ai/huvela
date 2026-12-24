<script setup lang="ts">
/**
 * Changing a scheduled Round: its Survey's latest revision is read, then the wizard opens on the
 * Round as it stands.
 */
import { HuvelaRegion } from '../../../kernel/screens';
import { useSurvey } from '../surveys/queries';
import RoundWizard from './RoundWizard.vue';
import type { RoundView } from './model';

const props = defineProps<{ round: RoundView }>();
const emit = defineEmits<{ saved: [id: string] }>();
const survey = useSurvey(() => props.round.surveyId);
</script>

<template>
  <HuvelaRegion :query="survey">
    <template #default="{ data: view }">
      <RoundWizard
        :survey="view"
        :round="round"
        @saved="id => emit('saved', id)"
      />
    </template>
  </HuvelaRegion>
</template>
