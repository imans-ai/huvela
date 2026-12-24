<script setup lang="ts">
/**
 * One relationship's standing against the profile of another Job: pick a Job (and whether the
 * person would lead others in it), and the comparison below shows each competency the Job expects.
 * Nothing is summed into a score.
 */
import { ref } from 'vue';
import { JobPicker } from '../../org';
import JobComparisonResult from './JobComparisonResult.vue';

defineProps<{ relationshipId: string }>();
const { t } = useI18n();
const jobId = ref('');
const leads = ref(false);
</script>

<template>
  <div class="flex flex-col gap-3">
    <UFormField
      name="targetJobId"
      :label="t('huvela.competencies.comparison.job')"
      :description="t('huvela.competencies.comparison.job_help')"
    >
      <JobPicker v-model="jobId" />
    </UFormField>
    <USwitch
      v-model="leads"
      :label="t('huvela.competencies.profiles.resolved.leads')"
    />
    <JobComparisonResult
      v-if="jobId"
      :key="`${jobId}:${leads}`"
      :relationship-id="relationshipId"
      :target-job-id="jobId"
      :leads="leads"
    />
  </div>
</template>
