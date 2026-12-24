<script setup lang="ts">
import { computed, ref } from 'vue';
import { PersonPicker } from '../../people';
import { useOpenPlan } from './queries';

const open = defineModel<boolean>('open', { default: false });
const { t } = useI18n();
const command = useOpenPlan();
const title = ref('');
const ownerPersonId = ref<string | null>(null);
const source = ref('');
const finding = ref('');
const hypothesis = ref('');
const target = ref<number | undefined>();
const reviewOn = ref('');
const dirty = computed(() => Boolean(title.value || ownerPersonId.value || source.value || finding.value || hypothesis.value || target.value !== undefined || reviewOn.value));

async function submit() {
  if (!ownerPersonId.value) return;
  const baselineResultId = source.value.trim().split(/[?#]/)[0]?.split('/').filter(Boolean).at(-1) ?? '';
  const result = await command.run({
    title: title.value, ownerPersonId: ownerPersonId.value, baselineResultId, finding: finding.value,
    hypothesis: hypothesis.value, reviewOn: reviewOn.value,
    ...(typeof target.value === 'number' ? { expectedEffect: { target: target.value } } : {}),
  });
  if (result) {
    open.value = false;
    await navigateTo(`/huvela/insights/action-plans/${result.planId}`);
  }
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="t('huvela.insights.plans.open')"
    form-id="insights-plan-open"
    :submit-label="t('huvela.insights.plans.open')"
    :loading="command.pending"
    :dirty="dirty"
  >
    <form
      id="insights-plan-open"
      class="flex flex-col gap-4"
      @submit.prevent="submit"
    >
      <UFormField
        :label="t('huvela.action_plans.fields.title')"
        :description="t('huvela.action_plans.fields.no_individuals')"
        required
      >
        <UInput
          v-model="title"
          class="w-full"
          :maxlength="200"
          required
        />
      </UFormField>
      <UFormField
        :label="t('huvela.insights.plans.source')"
        :description="t('huvela.insights.plans.sourceHelp')"
        required
      >
        <UInput
          v-model="source"
          class="w-full"
          required
        />
      </UFormField>
      <UFormField
        :label="t('huvela.action_plans.fields.owner')"
        required
      >
        <PersonPicker
          v-model="ownerPersonId"
          :label="t('huvela.action_plans.fields.owner')"
        />
      </UFormField>
      <UFormField
        :label="t('huvela.insights.plans.finding')"
        :description="t('huvela.action_plans.fields.no_individuals')"
        required
      >
        <UTextarea
          v-model="finding"
          class="w-full"
          :maxlength="2000"
          required
        />
      </UFormField>
      <UFormField
        :label="t('huvela.insights.plans.hypothesis')"
        :description="t('huvela.action_plans.fields.no_individuals')"
      >
        <UTextarea
          v-model="hypothesis"
          class="w-full"
          :maxlength="2000"
        />
      </UFormField>
      <UFormField :label="t('huvela.insights.plans.target')">
        <UInputNumber
          v-model="target"
          class="w-full"
          :step="0.1"
        />
      </UFormField>
      <UFormField
        :label="t('huvela.insights.plans.reviewDate')"
        required
      >
        <UInput
          v-model="reviewOn"
          class="w-full"
          type="date"
          required
        />
      </UFormField>
      <ImansFormError :message="command.message" />
    </form>
  </ImansFormSlideover>
</template>
