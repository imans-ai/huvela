<script setup lang="ts">
/**
 * Records why a Check-in did not happen: a reason and an optional note. Its item is then done; a
 * required milestone keeps the reason on the record.
 */
import { computed, watch } from 'vue';
import { z } from 'zod';
import { useOnboardingCommands } from './queries';
import { type CheckInView, SKIP_REASONS, type SkipReason } from './types';

const props = defineProps<{ checkIn: CheckInView | null }>();
const emit = defineEmits<{ saved: [] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const commands = useOnboardingCommands();

interface SkipState {
  reason: SkipReason;
  note: string;
}

const schema = z.object({ reason: z.enum(SKIP_REASONS), note: z.string().max(1000) });
const form = useImansForm(schema, { reason: 'absent', note: '' } as SkipState);

watch(open, (opened) => {
  if (opened) form.reset({ reason: 'absent', note: '' });
});

const reasonItems = computed(() => SKIP_REASONS.map(value => ({ value, label: t(`huvela.journeys.onboarding.skip_reasons.${value}`) })));

async function onSubmit(): Promise<void> {
  if (!props.checkIn) return;
  const note = form.state.note.trim();
  const saved = await commands.skipCheckIn.run({ checkInId: props.checkIn.id, reason: form.state.reason, note: note === '' ? null : note }, { expectedVersion: props.checkIn.version });
  if (!saved) {
    form.formError.value = commands.skipCheckIn.message ?? null;
    return;
  }
  form.markSaved();
  open.value = false;
  emit('saved');
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="t('huvela.journeys.onboarding.check_ins.skip_title', { days: checkIn?.milestone ?? 0 })"
    :form-id="form.id"
    :submit-label="t('huvela.journeys.onboarding.check_ins.skip')"
    :loading="commands.skipCheckIn.pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ t('huvela.journeys.onboarding.check_ins.skip_intro') }}
    </template>
    <UForm
      :id="form.id"
      :ref="form.id"
      :schema="form.schema"
      :state="form.state"
      class="flex flex-col gap-4"
      @submit="onSubmit"
    >
      <UFormField
        name="reason"
        :label="t('huvela.journeys.onboarding.check_ins.skip_reason')"
        required
      >
        <USelect
          v-model="form.state.reason"
          class="w-full"
          :items="reasonItems"
        />
      </UFormField>
      <UFormField
        name="note"
        :label="t('huvela.journeys.onboarding.check_ins.skip_note')"
      >
        <UTextarea
          v-model="form.state.note"
          class="w-full"
          :rows="3"
        />
      </UFormField>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>
