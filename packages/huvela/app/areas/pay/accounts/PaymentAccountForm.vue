<script setup lang="ts">
/**
 * Asks for pay to go to a new account, in a slideover: the worker for themself on "My pay", or HR
 * on the worker's behalf with a note of how they asked. The fields are drawn from the payment
 * scheme the server describes for the relationship's Legal Entity (Brazil: a bank account or a Pix
 * key; elsewhere an IBAN or a free reference). The requester confirms that the worker holds the
 * account. Nothing changes until someone else, neither the worker nor the requester, verifies and
 * approves it; the page says so before and after.
 */
import { computed, reactive, watch } from 'vue';
import { z } from 'zod';
import { showRowFailure } from '../adjustments/failure';
import { useRequestAccountChange } from './queries';
import { type PaymentRelationship, fieldKey } from './types';

const props = withDefaults(defineProps<{
  relationships: readonly PaymentRelationship[];
  /** The worker's own request; otherwise HR's for `personId`. */
  own?: boolean;
  personId?: string | null;
}>(), {
  own: false,
  personId: null,
});
const emit = defineEmits<{ saved: [] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const command = useRequestAccountChange(() => (props.own ? { own: true as const } : { own: false as const, personId: props.personId ?? '' }));

const schema = z.object({
  relationshipId: z.string().min(1),
  scheme: z.string().min(1),
  effectiveFrom: z.string(),
  holderConfirmed: z.boolean(),
  note: z.string().max(1000),
});
const initial = () => {
  const first = props.relationships[0];
  return { relationshipId: first?.relationshipId ?? '', scheme: first?.schemes[0]?.code ?? '', effectiveFrom: '', holderConfirmed: false, note: '' };
};
const form = useImansForm(schema, initial());
const details = reactive<Record<string, string>>({});

function clearDetails() {
  for (const key of Object.keys(details)) Reflect.deleteProperty(details, key);
}

watch(open, (opened) => {
  if (!opened) return;
  form.reset(initial());
  clearDetails();
});

const relationship = computed(() => props.relationships.find(item => item.relationshipId === form.state.relationshipId) ?? null);
const scheme = computed(() => relationship.value?.schemes.find(item => item.code === form.state.scheme) ?? null);
const relationshipItems = computed(() => props.relationships.map(item => ({ value: item.relationshipId, label: item.legalEntityName })));
const schemeItems = computed(() => (relationship.value?.schemes ?? []).map(item => ({ value: item.code, label: t(item.labelKey) })));

watch(() => form.state.relationshipId, () => {
  const schemes = relationship.value?.schemes ?? [];
  if (!schemes.some(item => item.code === form.state.scheme)) form.state.scheme = schemes[0]?.code ?? '';
});
watch(() => form.state.scheme, () => {
  clearDetails();
  for (const field of scheme.value?.fields ?? []) {
    if (field.kind === 'code' && field.options?.[0]) details[field.key] = field.options[0];
  }
}, { immediate: true });

const optionItems = (key: string, options: readonly string[]) => options.map(value => ({ value, label: t(`huvela.pay.accounts.options.${key}.${value}`) }));

async function onSubmit() {
  const fields = scheme.value?.fields ?? [];
  const saved = await command.run({
    relationshipId: form.state.relationshipId,
    scheme: form.state.scheme,
    details: Object.fromEntries(fields.map(field => [field.key, (details[field.key] ?? '').trim()]).filter(([, value]) => value !== '')),
    holderConfirmed: form.state.holderConfirmed,
    effectiveFrom: form.state.effectiveFrom || null,
    note: form.state.note.trim() || null,
  });
  if (!saved) {
    showRowFailure(form, command, [...Object.keys(form.state), 'details']);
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
    :title="t('huvela.pay.accounts.form.title')"
    :form-id="form.id"
    :submit-label="t('huvela.pay.accounts.form.submit')"
    :loading="command.pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ own ? t('huvela.pay.accounts.form.intro_own') : t('huvela.pay.accounts.form.intro_hr') }}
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
        v-if="relationships.length > 1"
        name="relationshipId"
        :label="t('huvela.pay.accounts.form.relationship')"
        required
      >
        <USelect
          v-model="form.state.relationshipId"
          class="w-full"
          :items="relationshipItems"
        />
      </UFormField>
      <UFormField
        name="scheme"
        :label="t('huvela.pay.accounts.form.scheme')"
        required
      >
        <USelect
          v-model="form.state.scheme"
          class="w-full"
          :items="schemeItems"
        />
      </UFormField>
      <UFormField
        v-for="field in scheme?.fields ?? []"
        :key="`${form.state.scheme}:${field.key}`"
        :name="`details.${field.key}`"
        :label="t(fieldKey(field))"
        :required="field.key !== 'bic'"
      >
        <USelect
          v-if="field.kind === 'code'"
          v-model="details[field.key]"
          class="w-full"
          :items="optionItems(field.key, field.options ?? [])"
        />
        <UInput
          v-else
          v-model="details[field.key]"
          class="w-full"
          :inputmode="field.kind === 'digits' ? 'numeric' : 'text'"
          :maxlength="field.maxLength"
          autocomplete="off"
        />
      </UFormField>
      <UFormField
        name="effectiveFrom"
        :label="t('huvela.pay.accounts.form.effective_from')"
        :description="t('huvela.pay.accounts.form.effective_from_help')"
      >
        <UInput
          v-model="form.state.effectiveFrom"
          type="date"
          class="w-full"
        />
      </UFormField>
      <UFormField
        v-if="!own"
        name="note"
        :label="t('huvela.pay.accounts.form.note')"
        :description="t('huvela.pay.accounts.form.note_help')"
        required
      >
        <UTextarea
          v-model="form.state.note"
          class="w-full"
          :rows="3"
          maxlength="1000"
        />
      </UFormField>
      <UFormField name="holderConfirmed">
        <UCheckbox
          v-model="form.state.holderConfirmed"
          :label="own ? t('huvela.pay.accounts.form.holder_own') : t('huvela.pay.accounts.form.holder_hr')"
        />
      </UFormField>
      <UAlert
        color="info"
        variant="subtle"
        icon="i-lucide-shield-check"
        :description="t('huvela.pay.accounts.form.four_eyes')"
      />
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>
