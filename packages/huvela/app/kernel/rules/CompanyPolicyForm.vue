<script setup lang="ts">
/**
 * Sets a Company Policy's value from a date, in a slideover, on the pattern of `LegalEntityForm`:
 * a new policy (Legal Entity and Rule Parameter chosen here) or a new version of an existing one.
 * The Country Pack checks the value on the server; a value outside the legal limit comes back on
 * the value field. A rate is typed as a percentage. A Correction replaces what was recorded from
 * the date and needs a reason; withdrawing ends the policy from the date.
 */
import { computed, watch } from 'vue';
import { StructurePicker } from '../structure';
import { useSetCompanyPolicy } from './queries';
import { type CompanyPolicyDetail, type CompanyPolicyRow, type RuleParameter, policyInput, policySchema, policyState } from './types';

const props = withDefaults(defineProps<{ parameters: readonly RuleParameter[]; policy?: CompanyPolicyRow | null }>(), { policy: null });
const emit = defineEmits<{ saved: [policy: CompanyPolicyDetail] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const editing = computed(() => Boolean(props.policy));
const today = () => new Date().toISOString().slice(0, 10);
const form = useImansForm(policySchema, policyState(props.policy, today()));

watch(open, (opened) => {
  if (!opened) return;
  form.reset(policyState(props.policy, today()));
});

const parameter = computed(() => props.parameters.find(item => item.key === form.state.parameterKey));
const parameterItems = computed(() => props.parameters.map(item => ({
  value: item.key,
  label: item.example ? `${t(item.labelKey)} · ${t('huvela.rules.parameters.example')}` : t(item.labelKey),
})));
const booleanItems = computed(() => [
  { value: 'true', label: t('huvela.rules.units.yes') },
  { value: 'false', label: t('huvela.rules.units.no') },
]);
const valueHint = computed(() => (parameter.value ? t(`huvela.rules.form.value_help.${parameter.value.unit}`) : undefined));

const command = useSetCompanyPolicy();
const FIELDS = ['legalEntityId', 'parameterKey', 'from', 'value', 'note', 'reason'];

async function onSubmit() {
  const saved = await command.run(policyInput(form.state, parameter.value), { expectedVersion: props.policy?.version ?? 0 });
  if (!saved) {
    const named = command.fields.filter(field => FIELDS.includes(field));
    const message = command.message ?? '';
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
    :title="editing ? t('huvela.rules.form.edit_title') : t('huvela.rules.form.create_title')"
    :form-id="form.id"
    :submit-label="t('huvela.rules.form.save')"
    :loading="command.pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ t('huvela.rules.form.intro') }}
    </template>
    <UForm
      :id="form.id"
      :ref="form.id"
      :schema="form.schema"
      :state="form.state"
      class="flex flex-col gap-4"
      @submit="onSubmit"
    >
      <template v-if="editing">
        <p class="text-sm text-muted">
          {{ t('huvela.rules.form.editing', { entity: policy!.legalEntityName, parameter: t(policy!.parameter.labelKey) }) }}
        </p>
      </template>
      <template v-else>
        <StructurePicker
          v-model="form.state.legalEntityId"
          kind="legal_entity"
          name="legalEntityId"
          :label="t('huvela.rules.fields.legal_entity')"
          required
        />
        <UFormField
          name="parameterKey"
          :label="t('huvela.rules.fields.parameter')"
          required
        >
          <USelect
            v-model="form.state.parameterKey"
            class="w-full"
            :items="parameterItems"
          />
        </UFormField>
      </template>
      <UFormField
        name="from"
        :label="t('huvela.rules.fields.from')"
        :description="t('huvela.rules.form.from_help')"
        required
      >
        <UInput
          v-model="form.state.from"
          class="w-full"
          type="date"
        />
      </UFormField>
      <USwitch
        v-if="editing"
        v-model="form.state.withdraw"
        :label="t('huvela.rules.form.withdraw')"
        :description="t('huvela.rules.form.withdraw_help')"
      />
      <UFormField
        v-if="!form.state.withdraw"
        name="value"
        :label="t('huvela.rules.fields.value')"
        :description="valueHint"
        required
      >
        <USelect
          v-if="parameter?.type === 'boolean'"
          v-model="form.state.value"
          class="w-full"
          :items="booleanItems"
        />
        <UInput
          v-else
          v-model="form.state.value"
          class="w-full"
          inputmode="decimal"
        />
      </UFormField>
      <UFormField
        name="note"
        :label="t('huvela.rules.fields.note')"
        :hint="t('huvela.rules.fields.optional')"
      >
        <UTextarea
          v-model="form.state.note"
          class="w-full"
          :rows="2"
        />
      </UFormField>
      <USwitch
        v-if="editing"
        v-model="form.state.correction"
        :label="t('huvela.rules.form.correction')"
        :description="t('huvela.rules.form.correction_help')"
      />
      <UFormField
        v-if="form.state.correction || form.state.withdraw"
        name="reason"
        :label="t('huvela.rules.fields.reason')"
        :required="form.state.correction"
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
