<script setup lang="ts">
/**
 * Leaves one effect of a termination as it is, in a slideover: HR decided not to restore it, or
 * changed a blocked absence by hand. A reason is required and kept.
 */
import { reactive, watch } from 'vue';
import { useDismissTerminationEffect } from './queries';
import type { TerminationEffect, TerminationEffectResult } from './types';

const props = defineProps<{ effect: TerminationEffect }>();
const emit = defineEmits<{ saved: [result: TerminationEffectResult] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const KEY = 'huvela.time_off_changes.terminations.dismiss';
const dismiss = useDismissTerminationEffect(() => props.effect.id);
const state = reactive<{ reason: string }>({ reason: '' });

watch(open, (opened) => {
  if (opened) state.reason = '';
});

async function onSubmit() {
  const saved = await dismiss.run({ reason: state.reason.trim() }, { expectedVersion: props.effect.version });
  if (!saved) return;
  open.value = false;
  emit('saved', saved);
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="t(`${KEY}.title`, { name: effect.personName })"
    form-id="time-off-dismiss-effect-form"
    :submit-label="t(`${KEY}.submit`)"
    :loading="dismiss.pending"
  >
    <template #intro>
      {{ t(`${KEY}.intro`) }}
    </template>
    <UForm
      id="time-off-dismiss-effect-form"
      :state="state"
      class="flex flex-col gap-4"
      @submit="onSubmit"
    >
      <UFormField
        name="reason"
        :label="t(`${KEY}.reason`)"
        required
      >
        <UTextarea
          v-model="state.reason"
          class="w-full"
          :rows="3"
        />
      </UFormField>
      <ImansFormError :message="dismiss.message" />
    </UForm>
  </ImansFormSlideover>
</template>
