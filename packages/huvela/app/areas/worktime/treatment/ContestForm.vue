<script setup lang="ts">
/**
 * The worker contests a treatment someone else applied to their day, or the day itself: a written
 * objection that goes to HR, never to the author of what is contested, and is answered in writing.
 * Correcting the time is still a request of its own; an open Contest keeps the day from closing.
 */
import { reactive, ref, watch } from 'vue';
import { useContest } from './queries';
import type { ContestTarget } from './types';

const props = defineProps<{ target: ContestTarget | null }>();
const emit = defineEmits<{ sent: [] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const KEY = 'huvela.worktime.treatment.contest_form';
const state = reactive<{ text: string }>({ text: '' });
const failure = ref<string | null>(null);
const send = useContest();

watch(open, (opened) => {
  if (!opened) return;
  state.text = '';
  failure.value = null;
});

async function onSubmit() {
  const target = props.target;
  if (!target) return;
  failure.value = null;
  const sent = await send.run({
    relationshipId: target.relationshipId,
    target: target.target,
    targetId: target.targetId,
    day: target.target === 'day' ? target.day : null,
    text: state.text,
  });
  if (!sent) {
    failure.value = send.message ?? null;
    return;
  }
  open.value = false;
  emit('sent');
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="t(`${KEY}.title`)"
    form-id="worktime-contest-form"
    :submit-label="t(`${KEY}.submit`)"
    :loading="send.pending"
    :dirty="state.text !== ''"
  >
    <template #intro>
      {{ t(`${KEY}.intro`) }}
    </template>
    <UForm
      id="worktime-contest-form"
      :state="state"
      class="flex flex-col gap-4"
      @submit="onSubmit"
    >
      <ImansFormError
        v-if="failure"
        :message="failure"
      />
      <UFormField
        name="text"
        :label="t(`${KEY}.text`)"
        :description="t(`${KEY}.text_help`)"
        required
      >
        <UTextarea
          v-model="state.text"
          class="w-full"
          :rows="5"
        />
      </UFormField>
    </UForm>
  </ImansFormSlideover>
</template>
