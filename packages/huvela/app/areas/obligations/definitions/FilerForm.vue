<script setup lang="ts">
/**
 * Sets who files a Filing Family at a Legal Entity from a date, in a slideover: the external
 * processor (the accounting office or payroll provider), or the employer's own team from the facts
 * Huvela gives them. Huvela transmits nothing in this release. A family whose events need an
 * authoritative engine (periodic) cannot be set to the employer's team.
 */
import { computed, watch } from 'vue';
import { useExternalParties } from '../../people';
import { useSettingsCommands } from './queries';
import { type FilerFormState, type FilerRow, type FilersView, filerFormInput, filerFormSchema } from './types';

const props = defineProps<{ legalEntityId: string; row: FilerRow | null; today: string }>();
const emit = defineEmits<{ saved: [view: FilersView] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const session = useImansSession();
const parties = session.can('huvela.people.manage') ? useExternalParties({ text: '', role: null, includeArchived: false }) : undefined;
const partyItems = computed(() => parties?.data?.parties.map(party => ({ label: party.name, value: party.id })) ?? []);
const initial = (): FilerFormState => ({ filer: props.row?.filer ?? 'processor', from: props.today, reason: '', externalPartyId: props.row?.externalPartyId ?? '' });
const form = useImansForm(filerFormSchema, initial());

watch(open, (opened) => {
  if (opened) form.reset(initial());
});

const commands = useSettingsCommands(null);
const filerItems = computed(() => [
  { value: 'processor', label: t('huvela.obligations.definitions.filers.processor'), description: t('huvela.obligations.definitions.filers.processor_help') },
  {
    value: 'huvela',
    label: t('huvela.obligations.definitions.filers.huvela'),
    description: props.row?.engineOnly ? t('huvela.obligations.definitions.filers.needs_engine') : t('huvela.obligations.definitions.filers.huvela_help'),
    disabled: props.row?.engineOnly ?? false,
  },
]);

async function onSubmit() {
  if (!props.row) return;
  const saved = await commands.setFiler.run({ ...filerFormInput(form.state, props.legalEntityId, props.row.filingFamily), eventType: props.row.eventType,
    externalPartyId: props.row.eventType && form.state.filer === 'processor' ? form.state.externalPartyId || null : null }, { expectedVersion: props.row.version });
  if (!saved) {
    const message = commands.setFiler.message ?? '';
    const named = commands.setFiler.fields.filter(field => field in form.state);
    form.clearErrors();
    if (named.length > 0) form.setServerErrors(Object.fromEntries(named.map(field => [field, message])));
    else form.formError.value = message;
    return;
  }
  form.markSaved();
  open.value = false;
  emit('saved', saved);
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="t('huvela.obligations.definitions.filers.form_title')"
    :form-id="form.id"
    :submit-label="t('huvela.obligations.definitions.filers.save')"
    :loading="commands.setFiler.pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ row ? (row.eventType ? `${row.eventType} · ${t(row.labelKey)}` : t(row.labelKey)) : '' }}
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
        name="filer"
        :label="t('huvela.obligations.definitions.filers.who')"
        required
      >
        <URadioGroup
          v-model="form.state.filer"
          :items="filerItems"
        />
      </UFormField>
      <UFormField
        v-if="row?.eventType && form.state.filer === 'processor' && parties"
        name="externalPartyId"
        :label="t('huvela.safety.settings.providers')"
      >
        <USelect
          v-model="form.state.externalPartyId"
          :items="[{ label: t('huvela.obligations.definitions.filers.default'), value: '' }, ...partyItems]"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="from"
        :label="t('huvela.obligations.definitions.filers.from')"
        :description="t('huvela.obligations.definitions.filers.from_help')"
        required
      >
        <UInput
          v-model="form.state.from"
          type="date"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="reason"
        :label="t('huvela.obligations.definitions.filers.reason')"
      >
        <UTextarea
          v-model="form.state.reason"
          class="w-full"
          :rows="2"
        />
      </UFormField>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>
