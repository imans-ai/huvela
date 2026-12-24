<script setup lang="ts">
/**
 * Records an instrument's classification in a country, by a registered professional: for Brazil a
 * psychological test (with its SATEPSI reference and the modes it authorises), not a psychological
 * test (with the Organization's own reference), or unclassified. Until then the instrument is
 * refused for anyone employed there.
 */
import { computed, watch } from 'vue';
import { z } from 'zod';
import { type InstrumentView, localized } from './model';
import { useAssessmentAction } from './queries';

const props = defineProps<{ instruments: readonly InstrumentView[] }>();
const emit = defineEmits<{ saved: [] }>();
const open = defineModel<boolean>('open', { default: false });

const { t, locale } = useI18n();
const command = useAssessmentAction<{ instrumentId: string; country: string; status: string; reference: string | null; authorisedModes: string[] }, unknown>('POST', 'classifications');

const STATUSES = ['not_psychological_test', 'psychological_test', 'unclassified'] as const;

interface ClassificationState {
  instrumentId: string;
  country: string;
  status: (typeof STATUSES)[number];
  reference: string;
  supervised: boolean;
  selfAdministered: boolean;
}

const schema = z.object({
  instrumentId: z.string().min(1),
  country: z.string().trim().length(2),
  status: z.enum(STATUSES),
  reference: z.string().trim().max(500),
  supervised: z.boolean(),
  selfAdministered: z.boolean(),
});
const initial = (): ClassificationState => ({ instrumentId: props.instruments[0]?.id ?? '', country: 'BR', status: 'not_psychological_test', reference: '', supervised: false, selfAdministered: false });
const form = useImansForm(schema, initial());

watch(open, (opened) => {
  if (opened) form.reset(initial());
});

const instrumentItems = computed(() => props.instruments.filter(item => item.origin !== 'external_result').map(item => ({ value: item.id, label: localized(item.latest.name, locale.value) })));
const statusItems = computed(() => STATUSES.map(status => ({ value: status, label: t(`huvela.assessments.classifications.${status}`) })));

async function onSubmit(): Promise<void> {
  const modes = [...(form.state.supervised ? ['supervised'] : []), ...(form.state.selfAdministered ? ['self_administered'] : [])];
  const done = await command.run({
    instrumentId: form.state.instrumentId,
    country: form.state.country.toUpperCase(),
    status: form.state.status,
    reference: form.state.reference.trim() || null,
    authorisedModes: form.state.status === 'psychological_test' ? modes : [],
  });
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
    :title="t('huvela.assessments.classify.title')"
    :form-id="form.id"
    :submit-label="t('huvela.assessments.classify.submit')"
    :loading="command.pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ t('huvela.assessments.classify.intro') }}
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
        name="instrumentId"
        :label="t('huvela.assessments.classify.instrument')"
        required
      >
        <USelect
          v-model="form.state.instrumentId"
          class="w-full"
          :items="instrumentItems"
        />
      </UFormField>
      <UFormField
        name="country"
        :label="t('huvela.assessments.classify.country')"
        :description="t('huvela.assessments.classify.country_help')"
        required
      >
        <UInput
          v-model="form.state.country"
          class="w-full"
          :maxlength="2"
        />
      </UFormField>
      <UFormField
        name="status"
        :label="t('huvela.assessments.classify.status')"
      >
        <URadioGroup
          v-model="form.state.status"
          :items="statusItems"
        />
      </UFormField>
      <UFormField
        name="reference"
        :label="t('huvela.assessments.classify.reference')"
        :description="t('huvela.assessments.classify.reference_help')"
      >
        <UInput
          v-model="form.state.reference"
          class="w-full"
        />
      </UFormField>
      <UFormField
        v-if="form.state.status === 'psychological_test'"
        name="supervised"
        :label="t('huvela.assessments.classify.modes')"
      >
        <div class="flex flex-col gap-2">
          <UCheckbox
            v-model="form.state.supervised"
            :label="t('huvela.assessments.administration.supervised')"
          />
          <UCheckbox
            v-model="form.state.selfAdministered"
            :label="t('huvela.assessments.administration.self_administered')"
          />
        </div>
      </UFormField>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>
