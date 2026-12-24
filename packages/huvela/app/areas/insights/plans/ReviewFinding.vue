<script setup lang="ts">
import { computed, ref } from 'vue';
import { JUDGEMENTS, type Judgement, useRecordReview } from './queries';

const props = defineProps<{ planId: string; version: number; reviewOn: string }>();
const emit = defineEmits<{ saved: [] }>();
const open = defineModel<boolean>('open', { default: false });
const { t } = useI18n();
const command = useRecordReview(() => props.planId);
const on = ref(props.reviewOn);
const observation = ref('');
const judgement = ref<Judgement>('unknown');
const options = computed(() => JUDGEMENTS.map(value => ({ value, label: t(`huvela.insights.plans.judgements.${value}`) })));
const dirty = computed(() => on.value !== props.reviewOn || observation.value !== '' || judgement.value !== 'unknown');

async function submit() {
  if (await command.run({ on: on.value, observation: observation.value, judgement: judgement.value }, { expectedVersion: props.version })) {
    open.value = false;
    observation.value = '';
    judgement.value = 'unknown';
    emit('saved');
  }
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="t('huvela.insights.plans.recordReview')"
    form-id="insights-plan-review"
    :submit-label="t('huvela.insights.plans.recordReview')"
    :loading="command.pending"
    :dirty="dirty"
  >
    <form
      id="insights-plan-review"
      class="flex flex-col gap-4"
      @submit.prevent="submit"
    >
      <UFormField
        :label="t('huvela.insights.plans.reviewDate')"
        required
      >
        <UInput
          v-model="on"
          type="date"
          class="w-full"
          required
        />
      </UFormField>
      <UFormField
        :label="t('huvela.insights.plans.observation')"
        :description="t('huvela.action_plans.fields.no_individuals')"
        required
      >
        <UTextarea
          v-model="observation"
          class="w-full"
          :maxlength="2000"
          required
        />
      </UFormField>
      <UFormField :label="t('huvela.insights.plans.judgement')">
        <USelect
          v-model="judgement"
          class="w-full"
          :items="options"
        />
      </UFormField>
      <ImansFormError :message="command.message" />
    </form>
  </ImansFormSlideover>
</template>
