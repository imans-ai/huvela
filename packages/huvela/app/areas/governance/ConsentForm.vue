<script setup lang="ts">
/**
 * Records a consent, in a slideover: whose, at which Legal Entity, to which optional purpose (the
 * Organization's list), and the Acceptance the person gave that proves it. Consent is recorded only
 * for optional processing; the server refuses anything the law requires on another basis.
 */
import { computed, watch } from 'vue';
import { useCatalogOptions } from '../../kernel/catalog';
import { useLegalEntities } from '../../kernel/structure';
import { useHuvelaCommand } from '../../kernel/screens';
import { useTimeFormat } from '../../kernel/time';
import PersonField from './PersonField.vue';
import { type ConsentState, consentSchema } from './forms';
import { useConsentProofs } from './queries';
import type { ConsentRow } from './types';

const emit = defineEmits<{ saved: [consent: ConsentRow] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const format = useTimeFormat();
const empty = (): ConsentState => ({ personId: '', legalEntityId: '', purpose: '', acceptanceId: '' });
const form = useImansForm(consentSchema, empty());
let idempotencyKey = `governance:${globalThis.crypto.randomUUID()}`;

watch(open, (opened) => {
  if (!opened) return;
  form.reset(empty());
  idempotencyKey = `governance:${globalThis.crypto.randomUUID()}`;
});

const entities = useLegalEntities();
const entityItems = computed(() => (entities.data ?? []).map(entity => ({ value: entity.id, label: entity.displayName })));
const purposes = useCatalogOptions('governance.consent_purpose', () => (form.state.legalEntityId ? { legalEntityId: form.state.legalEntityId } : {}));
const proofs = useConsentProofs(() => form.state.personId);
const proofItems = computed(() => (proofs.data ?? []).map(proof => ({
  value: proof.id,
  label: t('huvela.governance.consents.form.proof', { title: proof.documentTitle ?? t('huvela.governance.consents.form.untitled'), date: format.instant(proof.acceptedAt) }),
})));

const command = useHuvelaCommand<ConsentState, ConsentRow>('POST', '/api/huvela/ui/governance/consents');

async function onSubmit() {
  const saved = await command.run({ ...form.state }, { idempotencyKey });
  if (!saved) {
    const known = command.fields.filter(field => field in form.state);
    form.clearErrors();
    if (known.length > 0) form.setServerErrors(Object.fromEntries(known.map(field => [field, command.message ?? ''])));
    else form.formError.value = command.message ?? '';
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
    :title="t('huvela.governance.consents.form.title')"
    :form-id="form.id"
    :submit-label="t('huvela.governance.consents.form.submit')"
    :loading="command.pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ t('huvela.governance.consents.form.intro') }}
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
        :label="t('huvela.governance.fields.person')"
        required
      >
        <PersonField v-model="form.state.personId" />
      </UFormField>
      <UFormField
        name="legalEntityId"
        :label="t('huvela.governance.fields.legal_entity')"
        required
      >
        <USelect
          v-model="form.state.legalEntityId"
          class="w-full"
          :items="entityItems"
        />
      </UFormField>
      <UFormField
        name="purpose"
        :label="t('huvela.governance.fields.purpose')"
        :description="t('huvela.governance.fields.purpose_help')"
        required
      >
        <USelect
          v-model="form.state.purpose"
          class="w-full"
          :items="purposes.options.value"
        />
      </UFormField>
      <UFormField
        name="acceptanceId"
        :label="t('huvela.governance.fields.proof')"
        :description="proofItems.length === 0 ? t('huvela.governance.consents.form.no_proof') : t('huvela.governance.fields.proof_help')"
        required
      >
        <USelect
          v-model="form.state.acceptanceId"
          class="w-full"
          :items="proofItems"
          :disabled="proofItems.length === 0"
        />
      </UFormField>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>
