<script setup lang="ts">
/**
 * Cancels an approved request that has not started, in a slideover: the worker's own request with
 * nothing of it completed is cancelled at once; anyone else's, or one with a completed Formality,
 * goes to the request's route. The server decides which, and says so.
 */
import { reactive, watch } from 'vue';
import { useRequestCancellation } from './queries';
import type { ChangeResult } from './types';

const props = defineProps<{ requestId: string; version: number }>();
const emit = defineEmits<{ saved: [result: ChangeResult] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const KEY = 'huvela.time_off_changes.cancel';
const cancel = useRequestCancellation(() => props.requestId);
const state = reactive<{ reason: string }>({ reason: '' });

watch(open, (opened) => {
  if (opened) state.reason = '';
});

async function onSubmit() {
  const saved = await cancel.run({ reason: state.reason.trim() }, { expectedVersion: props.version });
  if (!saved) return;
  open.value = false;
  emit('saved', saved);
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="t(`${KEY}.title`)"
    form-id="time-off-cancel-form"
    :submit-label="t(`${KEY}.submit`)"
    :loading="cancel.pending"
  >
    <template #intro>
      {{ t(`${KEY}.intro`) }}
    </template>
    <UForm
      id="time-off-cancel-form"
      :state="state"
      class="flex flex-col gap-4"
      @submit="onSubmit"
    >
      <UFormField
        name="reason"
        :label="t(`${KEY}.reason`)"
        :description="t(`${KEY}.reason_help`)"
        required
      >
        <UTextarea
          v-model="state.reason"
          class="w-full"
          :rows="3"
        />
      </UFormField>
      <ImansFormError :message="cancel.message" />
    </UForm>
  </ImansFormSlideover>
</template>
