<script setup lang="ts">
/**
 * Records that a Feedback Session happened: the day and whether it was in person or remote. What
 * was said is never recorded.
 */
import { computed, watch } from 'vue';
import { z } from 'zod';
import { useAssessmentAction } from './queries';

const props = defineProps<{ applicationId: string; personName: string }>();
const emit = defineEmits<{ saved: [] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const command = useAssessmentAction<{ heldOn: string; mode: 'in_person' | 'remote' }, unknown>('POST', () => `professional/applications/${props.applicationId}/sessions`);

const MODES = ['in_person', 'remote'] as const;

interface SessionState {
  heldOn: string;
  mode: (typeof MODES)[number];
}

const schema = z.object({ heldOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), mode: z.enum(MODES) });
const form = useImansForm(schema, { heldOn: '', mode: 'in_person' } as SessionState);

watch(open, (opened) => {
  if (opened) form.reset({ heldOn: '', mode: 'in_person' });
});

const modeItems = computed(() => MODES.map(mode => ({ value: mode, label: t(`huvela.assessments.modes.${mode}`) })));

async function onSubmit(): Promise<void> {
  const done = await command.run({ heldOn: form.state.heldOn, mode: form.state.mode });
  if (!done) {
    form.formError.value = command.message ?? null;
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
    :title="t('huvela.assessments.session.title', { name: props.personName })"
    :form-id="form.id"
    :submit-label="t('huvela.assessments.session.submit')"
    :loading="command.pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ t('huvela.assessments.session.intro') }}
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
        name="heldOn"
        :label="t('huvela.assessments.session.held_on')"
        required
      >
        <UInput
          v-model="form.state.heldOn"
          type="date"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="mode"
        :label="t('huvela.assessments.session.mode')"
      >
        <URadioGroup
          v-model="form.state.mode"
          :items="modeItems"
        />
      </UFormField>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>
