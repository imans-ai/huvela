<script setup lang="ts">
import { ref, useId } from 'vue';
import { PersonPicker } from '../../people';
import { useHuvelaQuery } from '../../../kernel/screens';
import { CLIMATE_API, useClimateCommand } from '../surveys/queries';

const props = defineProps<{ roundId: string }>();
const { t } = useI18n();
const formId = useId();
const open = ref(false);
const first = ref<string | null>(null);
const second = ref<string | null>(null);
const third = ref<string | null>(null);
const roster = useHuvelaQuery<{ personIds: readonly string[]; version: number }>(() => `${CLIMATE_API}/rounds/${props.roundId}/comment-reviewers`);
const command = useClimateCommand<{ personIds: string[] }, unknown>('POST', () => `rounds/${props.roundId}/comment-reviewers`);

function edit() {
  first.value = null;
  second.value = null;
  third.value = null;
  open.value = true;
}

async function save() {
  const personIds = [first.value, second.value, third.value].filter((id): id is string => id !== null);
  if (await command.run({ personIds }, { expectedVersion: roster.data?.version ?? 0 })) {
    open.value = false;
    await roster.refresh();
  }
}
</script>

<template>
  <UButton
    color="neutral"
    variant="outline"
    :label="t('huvela.climateComments.reviewers')"
    :disabled="roster.status !== 'ready'"
    class="self-start"
    @click="edit"
  />
  <ImansFormSlideover
    v-model:open="open"
    :title="t('huvela.climateComments.reviewers')"
    :form-id="formId"
    :submit-label="t('huvela.climateComments.save')"
    :loading="command.pending"
  >
    <template #intro>
      {{ t('huvela.climateComments.rosterHelp', { count: roster.data?.personIds.length ?? 0 }) }}
    </template>
    <UForm
      :id="formId"
      :state="{}"
      class="flex flex-col gap-4"
      @submit="save"
    >
      <UFormField
        :label="t('huvela.climateComments.reviewer', { number: 1 })"
        required
      >
        <PersonPicker
          v-model="first"
          :label="t('huvela.climateComments.reviewer', { number: 1 })"
        />
      </UFormField>
      <UFormField :label="t('huvela.climateComments.reviewer', { number: 2 })">
        <PersonPicker
          v-model="second"
          :label="t('huvela.climateComments.reviewer', { number: 2 })"
        />
      </UFormField>
      <UFormField :label="t('huvela.climateComments.reviewer', { number: 3 })">
        <PersonPicker
          v-model="third"
          :label="t('huvela.climateComments.reviewer', { number: 3 })"
        />
      </UFormField>
      <ImansFormError :message="command.message ?? null" />
    </UForm>
  </ImansFormSlideover>
</template>
