<script setup lang="ts">
/**
 * Chooses the newcomer's Buddy: a colleague who holds the Journey Role `buddy` until the Journey
 * ends, gets the buddy's Tasks and reads the journey card and the brief, never the Check-ins.
 * Choosing again replaces the Buddy.
 */
import { watch } from 'vue';
import { z } from 'zod';
import { PersonPicker } from '../../people';
import { useOnboardingCommands } from './queries';
import type { OnboardingView } from './types';

const props = defineProps<{ onboarding: OnboardingView }>();
const emit = defineEmits<{ saved: [] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const commands = useOnboardingCommands();

interface BuddyState {
  personId: string | null;
}

const schema = z.object({ personId: z.string().min(1) });
const form = useImansForm(schema, { personId: null } as BuddyState);

watch(open, (opened) => {
  if (opened) form.reset({ personId: props.onboarding.buddy?.personId ?? null });
});

async function onSubmit(): Promise<void> {
  if (!form.state.personId) return;
  const saved = await commands.chooseBuddy.run({ journeyId: props.onboarding.journeyId, personId: form.state.personId }, { expectedVersion: props.onboarding.version });
  if (!saved) {
    form.formError.value = commands.chooseBuddy.message ?? null;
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
    :title="t('huvela.journeys.onboarding.buddy.form_title')"
    :form-id="form.id"
    :submit-label="t('huvela.journeys.onboarding.buddy.submit')"
    :loading="commands.chooseBuddy.pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ t('huvela.journeys.onboarding.buddy.form_intro') }}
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
        name="personId"
        :label="t('huvela.journeys.onboarding.buddy.person')"
        required
      >
        <PersonPicker
          v-model="form.state.personId"
          :label="t('huvela.journeys.onboarding.buddy.person')"
        />
      </UFormField>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>
