<script setup lang="ts">
/**
 * Fills the First-day Brief: arrival time and time zone, the place (by default the Establishment's
 * address) or a link, whom to ask for, what to bring, the agenda and the support channels. A draft
 * may have gaps; the server asks a brief it releases for a time and a place or a link, and a
 * released brief may still be corrected.
 */
import { watch } from 'vue';
import { z } from 'zod';
import { PersonPicker } from '../../people';
import { useOnboardingCommands } from './queries';
import type { BriefFields, OnboardingView } from './types';

const props = defineProps<{ onboarding: OnboardingView }>();
const emit = defineEmits<{ saved: [] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const commands = useOnboardingCommands();

interface BriefState {
  arrivalTime: string;
  timeZone: string;
  place: string;
  link: string;
  contactPersonId: string | null;
  contactNote: string;
  whatToBring: string;
  agenda: string;
  support: string;
}

const schema = z.object({
  arrivalTime: z.string().regex(/^(?:(?:[01]\d|2[0-3]):[0-5]\d)?$/),
  timeZone: z.string().max(64),
  place: z.string().max(300),
  link: z.string().regex(/^(?:https:\/\/\S+)?$/).max(500),
  contactPersonId: z.string().nullable(),
  contactNote: z.string().max(300),
  whatToBring: z.string().max(1000),
  agenda: z.string().max(2000),
  support: z.string().max(1000),
});

const initial = (): BriefState => {
  const brief = props.onboarding.brief;
  return {
    arrivalTime: brief?.arrivalTime ?? '',
    timeZone: brief?.timeZone ?? '',
    place: brief?.place ?? '',
    link: brief?.link ?? '',
    contactPersonId: brief?.contactPersonId ?? null,
    contactNote: brief?.contactNote ?? '',
    whatToBring: brief?.whatToBring ?? '',
    agenda: brief?.agenda ?? '',
    support: brief?.support ?? '',
  };
};
const form = useImansForm(schema, initial());
const { formError } = form;
const fieldValue = <K extends keyof BriefState>(key: K): BriefState[K] => form.state[key];
function setField<K extends keyof BriefState>(key: K, value: BriefState[K]): void {
  form.state[key] = value;
}

watch(open, (opened) => {
  if (opened) form.reset(initial());
});

const given = (value: string): string | null => (value.trim() === '' ? null : value.trim());

async function onSubmit(): Promise<void> {
  const body: BriefFields & { journeyId: string } = {
    journeyId: props.onboarding.journeyId,
    arrivalTime: given(form.state.arrivalTime),
    timeZone: given(form.state.timeZone),
    place: given(form.state.place),
    link: given(form.state.link),
    contactPersonId: form.state.contactPersonId,
    contactNote: given(form.state.contactNote),
    whatToBring: given(form.state.whatToBring),
    agenda: given(form.state.agenda),
    support: given(form.state.support),
  };
  const saved = await commands.saveBrief.run(body, props.onboarding.brief ? { expectedVersion: props.onboarding.brief.version } : {});
  if (!saved) {
    form.formError.value = commands.saveBrief.message ?? null;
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
    :title="t('huvela.journeys.onboarding.brief.form_title')"
    :form-id="form.id"
    :submit-label="t('huvela.journeys.onboarding.brief.save')"
    :loading="commands.saveBrief.pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ t('huvela.journeys.onboarding.brief.form_intro') }}
    </template>
    <UForm
      :id="form.id"
      :ref="form.id"
      :schema="form.schema"
      :state="form.state"
      class="flex flex-col gap-4"
      @submit="onSubmit"
    >
      <div class="grid grid-cols-1 gap-4 @3xl:grid-cols-2">
        <UFormField
          name="arrivalTime"
          :label="t('huvela.journeys.onboarding.brief.arrival_time')"
        >
          <UInput
            v-model="form.state.arrivalTime"
            type="time"
            class="w-full"
          />
        </UFormField>
        <UFormField
          name="timeZone"
          :label="t('huvela.journeys.onboarding.brief.time_zone')"
          :description="t('huvela.journeys.onboarding.brief.time_zone_help')"
        >
          <UInput
            v-model="form.state.timeZone"
            class="w-full"
            placeholder="America/Sao_Paulo"
          />
        </UFormField>
      </div>
      <UFormField
        name="place"
        :label="t('huvela.journeys.onboarding.brief.place')"
        :description="t('huvela.journeys.onboarding.brief.place_help')"
      >
        <UInput
          v-model="form.state.place"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="link"
        :label="t('huvela.journeys.onboarding.brief.link')"
      >
        <UInput
          :model-value="fieldValue('link')"
          type="url"
          class="w-full"
          placeholder="https://"
          @update:model-value="setField('link', $event ?? '')"
        />
      </UFormField>
      <UFormField
        name="contactPersonId"
        :label="t('huvela.journeys.onboarding.brief.contact')"
      >
        <PersonPicker
          :model-value="fieldValue('contactPersonId')"
          :label="t('huvela.journeys.onboarding.brief.contact')"
          @update:model-value="setField('contactPersonId', $event ?? null)"
        />
      </UFormField>
      <UFormField
        name="contactNote"
        :label="t('huvela.journeys.onboarding.brief.contact_note')"
      >
        <UInput
          :model-value="fieldValue('contactNote')"
          class="w-full"
          @update:model-value="setField('contactNote', $event ?? '')"
        />
      </UFormField>
      <UFormField
        name="whatToBring"
        :label="t('huvela.journeys.onboarding.brief.what_to_bring')"
      >
        <UTextarea
          :model-value="fieldValue('whatToBring')"
          class="w-full"
          :rows="3"
          @update:model-value="setField('whatToBring', $event ?? '')"
        />
      </UFormField>
      <UFormField
        name="agenda"
        :label="t('huvela.journeys.onboarding.brief.agenda')"
      >
        <UTextarea
          :model-value="fieldValue('agenda')"
          class="w-full"
          :rows="4"
          @update:model-value="setField('agenda', $event ?? '')"
        />
      </UFormField>
      <UFormField
        name="support"
        :label="t('huvela.journeys.onboarding.brief.support')"
      >
        <UTextarea
          :model-value="fieldValue('support')"
          class="w-full"
          :rows="2"
          @update:model-value="setField('support', $event ?? '')"
        />
      </UFormField>
      <ImansFormError :message="formError" />
    </UForm>
  </ImansFormSlideover>
</template>
