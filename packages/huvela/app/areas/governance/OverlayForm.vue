<script setup lang="ts">
/**
 * Records a Legal Entity's overlay of one processing activity from a date, in a slideover: a
 * controller other than the Legal Entity, how to reach the privacy officer, the recipients (one per
 * line), notes on the legal basis and a retention at or above the legal minimum.
 */
import { watch } from 'vue';
import { useHuvelaCommand } from '../../kernel/screens';
import { type OverlayState, overlayInput, overlaySchema } from './forms';
import type { RegistryEntity } from './types';

const props = defineProps<{ activity: string; activityLabel: string; entity: RegistryEntity }>();
const emit = defineEmits<{ saved: [] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const initial = (): OverlayState => {
  const overlay = props.entity.overlay;
  return {
    from: new Date().toISOString().slice(0, 10),
    controller: overlay?.controller ?? '',
    privacyOfficer: overlay?.privacyOfficer ?? '',
    recipients: (overlay?.recipients ?? []).join('\n'),
    legalBasisNotes: overlay?.legalBasisNotes ?? '',
    retentionMonths: overlay?.retentionMonths === null || overlay?.retentionMonths === undefined ? '' : String(overlay.retentionMonths),
    reason: '',
  };
};
const form = useImansForm(overlaySchema, initial());

watch(open, (opened) => {
  if (opened) form.reset(initial());
});

const command = useHuvelaCommand<ReturnType<typeof overlayInput>, unknown>('POST', '/api/huvela/ui/governance/registry/overlays');

async function onSubmit() {
  const saved = await command.run(overlayInput(form.state, { legalEntityId: props.entity.legalEntityId, activity: props.activity }), { expectedVersion: props.entity.overlayVersion });
  if (saved === undefined) {
    const known = command.fields.filter(field => field in form.state);
    form.clearErrors();
    if (known.length > 0) form.setServerErrors(Object.fromEntries(known.map(field => [field, command.message ?? ''])));
    else form.formError.value = command.message ?? '';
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
    :title="t('huvela.governance.registry.form.title', { activity: activityLabel, entity: entity.legalEntityName })"
    :form-id="form.id"
    :submit-label="t('huvela.governance.registry.form.submit')"
    :loading="command.pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ t('huvela.governance.registry.form.intro') }}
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
        name="from"
        :label="t('huvela.governance.fields.effective_from')"
        required
      >
        <UInput
          v-model="form.state.from"
          class="w-full"
          type="date"
        />
      </UFormField>
      <UFormField
        name="controller"
        :label="t('huvela.governance.fields.controller')"
        :description="t('huvela.governance.fields.controller_help')"
        :hint="t('huvela.governance.fields.optional')"
      >
        <UInput
          v-model="form.state.controller"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="privacyOfficer"
        :label="t('huvela.governance.fields.privacy_officer')"
        :hint="t('huvela.governance.fields.optional')"
      >
        <UInput
          v-model="form.state.privacyOfficer"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="recipients"
        :label="t('huvela.governance.fields.recipients')"
        :description="t('huvela.governance.fields.recipients_help')"
        :hint="t('huvela.governance.fields.optional')"
      >
        <UTextarea
          v-model="form.state.recipients"
          class="w-full"
          :rows="3"
        />
      </UFormField>
      <UFormField
        name="legalBasisNotes"
        :label="t('huvela.governance.fields.legal_basis_notes')"
        :hint="t('huvela.governance.fields.optional')"
      >
        <UTextarea
          v-model="form.state.legalBasisNotes"
          class="w-full"
          :rows="3"
        />
      </UFormField>
      <UFormField
        name="retentionMonths"
        :label="t('huvela.governance.fields.retention_months')"
        :description="entity.legalMinimum ? t('huvela.governance.registry.minimum', { count: entity.legalMinimum.months }) : t('huvela.governance.registry.no_minimum')"
        :hint="t('huvela.governance.fields.optional')"
      >
        <UInput
          v-model="form.state.retentionMonths"
          class="w-full"
          inputmode="numeric"
        />
      </UFormField>
      <UFormField
        name="reason"
        :label="t('huvela.governance.fields.reason')"
        :hint="t('huvela.governance.fields.optional')"
      >
        <UInput
          v-model="form.state.reason"
          class="w-full"
        />
      </UFormField>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>
