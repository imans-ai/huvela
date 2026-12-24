<script setup lang="ts">
/**
 * Registers a Collective Agreement in a slideover, on the pattern of `LegalEntityForm`: the Legal
 * Entity and, optionally, one Establishment and the declared category it covers; the instrument the
 * country's pack knows; the parties; the term; and, when it renews one, its predecessor. An
 * addendum names its principal instead and takes the principal's instrument and scope. The pack
 * checks the term on the server (in Brazil, two years at most).
 */
import { computed, watch } from 'vue';
import { useRegisterAgreement } from './agreements-queries';
import {
  type AgreementDetail, type AgreementSummary, EVERY_ESTABLISHMENT, type LegalEntityChoice, NONE, agreementInput, agreementSchema, agreementState,
  employerRole, newCommandKey, showRefusal,
} from './agreements-types';

const props = defineProps<{ legalEntities: readonly LegalEntityChoice[]; agreements: readonly AgreementSummary[] }>();
const emit = defineEmits<{ saved: [agreement: AgreementDetail] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const form = useImansForm(agreementSchema, agreementState());
let commandKey = newCommandKey();

watch(open, (opened) => {
  if (!opened) return;
  form.reset(agreementState());
  commandKey = newCommandKey();
});

const addendum = computed(() => form.state.principalId !== NONE);
const entity = computed(() => props.legalEntities.find(item => item.id === form.state.legalEntityId));
const instrument = computed(() => entity.value?.instruments.find(item => item.code === form.state.instrument));

const entityItems = computed(() => props.legalEntities.map(item => ({ value: item.id, label: item.name })));
const establishmentItems = computed(() => [
  { value: EVERY_ESTABLISHMENT, label: t('huvela.agreements.form.every_establishment') },
  ...(entity.value?.establishments ?? []).map(item => ({ value: item.id, label: item.name })),
]);
const instrumentItems = computed(() => (entity.value?.instruments ?? []).map(item => ({ value: item.code, label: t(item.labelKey) })));
const principals = computed(() => [
  { value: NONE, label: t('huvela.agreements.form.not_addendum') },
  ...props.agreements.filter(item => item.principalId === null).map(item => ({ value: item.id, label: item.title })),
]);
const predecessors = computed(() => [
  { value: NONE, label: t('huvela.agreements.form.no_predecessor') },
  ...props.agreements.filter(item => item.principalId === null).map(item => ({ value: item.id, label: item.title })),
]);
const employerLabel = computed(() => t(`huvela.agreements.parties.${employerRole(instrument.value)}`));

const command = useRegisterAgreement();

async function onSubmit() {
  const saved = await command.run(agreementInput(form.state, instrument.value), { idempotencyKey: commandKey });
  if (!saved) {
    showRefusal(form, command, Object.keys(form.state));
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
    :title="t('huvela.agreements.form.create_title')"
    :form-id="form.id"
    :submit-label="t('huvela.agreements.form.save')"
    :loading="command.pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ t('huvela.agreements.form.intro') }}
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
        name="principalId"
        :label="t('huvela.agreements.fields.principal')"
        :description="t('huvela.agreements.form.principal_help')"
      >
        <USelect
          v-model="form.state.principalId"
          class="w-full"
          :items="principals"
        />
      </UFormField>
      <template v-if="!addendum">
        <UFormField
          name="legalEntityId"
          :label="t('huvela.agreements.fields.legal_entity')"
          required
        >
          <USelect
            v-model="form.state.legalEntityId"
            class="w-full"
            :items="entityItems"
          />
        </UFormField>
        <UFormField
          name="establishmentId"
          :label="t('huvela.agreements.fields.establishment')"
        >
          <USelect
            v-model="form.state.establishmentId"
            class="w-full"
            :items="establishmentItems"
          />
        </UFormField>
        <UFormField
          name="category"
          :label="t('huvela.agreements.fields.category')"
          :description="t('huvela.agreements.form.category_help')"
          :hint="t('huvela.agreements.fields.optional')"
        >
          <UInput
            v-model="form.state.category"
            class="w-full"
          />
        </UFormField>
        <UFormField
          name="instrument"
          :label="t('huvela.agreements.fields.instrument')"
          required
        >
          <USelect
            v-model="form.state.instrument"
            class="w-full"
            :items="instrumentItems"
          />
        </UFormField>
      </template>
      <UFormField
        name="title"
        :label="t('huvela.agreements.fields.title')"
        required
      >
        <UInput
          v-model="form.state.title"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="registration"
        :label="t('huvela.agreements.fields.registration')"
        :hint="t('huvela.agreements.fields.optional')"
      >
        <UInput
          v-model="form.state.registration"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="workerUnion"
        :label="t('huvela.agreements.parties.worker_union')"
        required
      >
        <UInput
          v-model="form.state.workerUnion"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="workerUnionTaxId"
        :label="t('huvela.agreements.fields.tax_id')"
        :hint="t('huvela.agreements.fields.optional')"
      >
        <UInput
          v-model="form.state.workerUnionTaxId"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="employerParty"
        :label="employerLabel"
        :hint="t('huvela.agreements.fields.optional')"
      >
        <UInput
          v-model="form.state.employerParty"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="validFrom"
        :label="t('huvela.agreements.fields.valid_from')"
        required
      >
        <UInput
          v-model="form.state.validFrom"
          class="w-full"
          type="date"
        />
      </UFormField>
      <UFormField
        name="validTo"
        :label="t('huvela.agreements.fields.valid_to')"
        :description="t('huvela.agreements.form.valid_to_help')"
      >
        <UInput
          v-model="form.state.validTo"
          class="w-full"
          type="date"
        />
      </UFormField>
      <UFormField
        name="signedOn"
        :label="t('huvela.agreements.fields.signed_on')"
        :hint="t('huvela.agreements.fields.optional')"
      >
        <UInput
          v-model="form.state.signedOn"
          class="w-full"
          type="date"
        />
      </UFormField>
      <UFormField
        v-if="!addendum"
        name="predecessorId"
        :label="t('huvela.agreements.fields.predecessor')"
        :description="t('huvela.agreements.form.predecessor_help')"
      >
        <USelect
          v-model="form.state.predecessorId"
          class="w-full"
          :items="predecessors"
        />
      </UFormField>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>
