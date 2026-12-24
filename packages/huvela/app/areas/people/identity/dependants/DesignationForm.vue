<script setup lang="ts">
/**
 * Designates a Dependant for a purpose in a slideover: HR applies it at once on a Person Record;
 * the person proposes it on "My record" (it waits for HR's decision). The purpose decides which
 * fields are asked; the scope is one of the person's relationships or a whole Legal Entity. When
 * the purpose is exclusive and the same Dependant is already claimed by someone else, the save
 * goes through and the parent shows the warning it returns.
 */
import { computed, ref, watch } from 'vue';
import type { DesignationPayload } from './payloads';
import { useDesignate, useProposeDesignation } from './queries';
import type { Dependant, Designation, DesignationWarning, DependantsMode, PurposeOption, ScopeOption } from './types';

const props = withDefaults(defineProps<{
  mode: DependantsMode;
  dependant: Dependant | null;
  purposes: readonly PurposeOption[];
  scopes: readonly ScopeOption[];
  designation?: Designation | null;
  today: string;
}>(), {
  designation: null,
});
const emit = defineEmits<{ saved: [warnings: readonly DesignationWarning[]] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const formId = 'identity-dependants-designation';
const purpose = ref('');
const scope = ref('');
const validFrom = ref('');
const validTo = ref('');
const data = ref<Record<string, string>>({});
const formError = ref<string | null>(null);
let idempotencyKey = '';

const purposeItems = computed(() => props.purposes
  .filter(item => !props.dependant || item.relations.length === 0 || item.relations.includes(props.dependant.relation))
  .map(item => ({ value: item.key, label: t(item.labelKey) })));
const selectedPurpose = computed<PurposeOption | null>(() => props.purposes.find(item => item.key === purpose.value) ?? null);

const scopeItems = computed(() => {
  const relationships = props.scopes.map(item => ({
    value: `relationship:${item.relationshipId}`,
    label: item.registrationNumber
      ? t('huvela.people.identity_dependants.form.scope_relationship', { entity: item.legalEntityName, number: item.registrationNumber })
      : t('huvela.people.identity_dependants.form.scope_relationship_unnumbered', { entity: item.legalEntityName }),
  }));
  const entities = [...new Map(props.scopes.map(item => [item.legalEntityId, item.legalEntityName])).entries()].map(([id, entity]) => ({
    value: `legal_entity:${id}`,
    label: t('huvela.people.identity_dependants.form.scope_entity', { entity }),
  }));
  return [...relationships, ...entities];
});

watch(open, (opened) => {
  if (!opened) return;
  const current = props.designation;
  purpose.value = current?.purpose ?? purposeItems.value[0]?.value ?? '';
  scope.value = current
    ? (current.relationshipId ? `relationship:${current.relationshipId}` : `legal_entity:${current.legalEntityId}`)
    : scopeItems.value[0]?.value ?? '';
  validFrom.value = current?.validFrom ?? props.today;
  validTo.value = current?.validTo ?? '';
  data.value = { ...current?.data };
  formError.value = null;
  idempotencyKey = `people:${globalThis.crypto.randomUUID()}`;
});

const designate = useDesignate();
const propose = useProposeDesignation();
const command = computed(() => (props.mode === 'hr' ? designate : propose));

const fieldItems = (codes: readonly { readonly code: string; readonly labelKey: string }[]) => codes.map(item => ({ value: item.code, label: t(item.labelKey) }));

async function onSubmit() {
  if (!props.dependant) return;
  const [kind, id] = scope.value.split(':');
  const fields = selectedPurpose.value?.fields ?? [];
  const payload: DesignationPayload = {
    id: props.designation?.id ?? null,
    dependantId: props.dependant.id,
    purpose: purpose.value,
    scope: kind === 'relationship' ? 'relationship' : 'legal_entity',
    relationshipId: kind === 'relationship' ? id ?? null : null,
    legalEntityId: kind === 'legal_entity' ? id ?? null : null,
    validFrom: validFrom.value,
    validTo: validTo.value || null,
    data: Object.fromEntries(fields.map(field => [field.code, (data.value[field.code] ?? '').trim()]).filter(([, value]) => value !== '')),
  };
  const options = props.designation ? { expectedVersion: props.designation.version } : { idempotencyKey };
  const saved = await command.value.run(payload, options);
  if (!saved) {
    formError.value = command.value.message ?? null;
    return;
  }
  open.value = false;
  emit('saved', saved.warnings);
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="mode === 'self' ? t('huvela.people.identity_dependants.designations.propose_title') : t('huvela.people.identity_dependants.designations.add_title')"
    :form-id="formId"
    :submit-label="mode === 'self' ? t('huvela.people.identity_dependants.form.propose_submit') : t('huvela.people.identity_dependants.form.save')"
    :loading="command.pending"
    :dirty="true"
  >
    <template #intro>
      {{ t('huvela.people.identity_dependants.designations.intro', { name: dependant?.name ?? '' }) }}
    </template>
    <form
      :id="formId"
      class="flex flex-col gap-4"
      @submit.prevent="onSubmit"
    >
      <UFormField
        name="purpose"
        :label="t('huvela.people.identity_dependants.fields.purpose')"
        required
      >
        <USelect
          v-model="purpose"
          class="w-full"
          :items="purposeItems"
          :disabled="designation !== null"
        />
      </UFormField>
      <UFormField
        name="scope"
        :label="t('huvela.people.identity_dependants.fields.scope')"
        :description="t('huvela.people.identity_dependants.fields.scope_help')"
        required
      >
        <USelect
          v-model="scope"
          class="w-full"
          :items="scopeItems"
        />
      </UFormField>
      <div class="grid gap-4 @md:grid-cols-2">
        <UFormField
          name="validFrom"
          :label="t('huvela.people.identity_dependants.fields.valid_from')"
          required
        >
          <UInput
            v-model="validFrom"
            type="date"
            class="w-full"
          />
        </UFormField>
        <UFormField
          name="validTo"
          :label="t('huvela.people.identity_dependants.fields.valid_to')"
        >
          <UInput
            v-model="validTo"
            type="date"
            class="w-full"
          />
        </UFormField>
      </div>
      <template v-if="selectedPurpose">
        <UFormField
          v-for="field in selectedPurpose.fields"
          :key="field.code"
          :name="`data.${field.code}`"
          :label="t(field.labelKey)"
          :required="field.required"
        >
          <USelect
            v-if="field.type === 'code'"
            v-model="data[field.code]"
            class="w-full"
            :items="fieldItems(field.codes)"
          />
          <UInput
            v-else
            v-model="data[field.code]"
            class="w-full"
            :type="field.type === 'date' ? 'date' : 'text'"
          />
        </UFormField>
        <p
          v-if="selectedPurpose.evidenceRequired"
          class="text-sm text-muted"
        >
          {{ t('huvela.people.identity_dependants.designations.evidence_note') }}
        </p>
      </template>
      <ImansFormError :message="formError" />
    </form>
  </ImansFormSlideover>
</template>
