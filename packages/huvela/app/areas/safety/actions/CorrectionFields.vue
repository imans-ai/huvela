<script setup lang="ts">
import { PersonPicker } from '../../people';
import { controlOptions, type CorrectionDraft } from './forms';

const draft = defineModel<CorrectionDraft>({ required: true });
const { t } = useI18n();
const key = 'huvela.safetyActions';
</script>

<template>
  <div class="grid gap-3">
    <PersonPicker
      v-model="draft.ownerPersonId"
      :label="t(`${key}.owner`)"
    />
    <UFormField :label="t(`${key}.dueOn`)">
      <UInput
        v-model="draft.dueOn"
        type="date"
        required
        class="w-full"
      />
    </UFormField>
    <UFormField :label="t(`${key}.control`)">
      <USelect
        v-model="draft.controlLevel"
        :items="controlOptions.map(value => ({ value, label: t(`${key}.controls.${value}`) }))"
        class="w-full"
      />
    </UFormField>
    <UCheckbox
      v-model="draft.verificationRequired"
      :label="t(`${key}.verificationRequired`)"
    />
    <UFormField :label="t(`${key}.verificationAfterDays`)">
      <UInput
        v-model="draft.afterDays"
        type="number"
        :min="0"
        :max="3650"
        required
        class="w-full"
      />
    </UFormField>
  </div>
</template>
