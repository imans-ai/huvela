<script setup lang="ts">
/**
 * Adds an identifier to a Person, corrects a wrong value or ends one's validity, in a slideover.
 *
 * - Add: the schemes come from the pack of the issuing country (the primary one first); the value
 *   is normalised and validated by the server. A unique value another Person holds is a conflict
 *   to review: the strip says so and, when the viewer may see that Person, links to them.
 * - Correct: the wrong row is kept, marked corrected; a reason is required.
 * - End: the last day the identifier is valid (an expired passport).
 */
import { computed, ref, watch } from 'vue';
import { countryOptions, defaultScheme, identifierPayload, identifierSchema, identifierState } from './forms';
import { useAddIdentifier, useCorrectIdentifier, useEndIdentifier, useIdentifierSchemes } from './queries';
import { type Identifier, placeFailure } from './types';

const props = withDefaults(defineProps<{
  personId: string;
  mode: 'add' | 'correct' | 'end';
  identifier?: Identifier | null;
  today: string;
}>(), {
  identifier: null,
});
const emit = defineEmits<{ saved: [] }>();
const open = defineModel<boolean>('open', { default: false });

const { t, locale } = useI18n();
const form = useImansForm(identifierSchema, identifierState());
const reason = ref('');
const endOn = ref(props.today);
const conflictWith = ref<string | null>(null);
let idempotencyKey = '';

const country = computed(() => (form.state.issuingCountry.length === 2 ? form.state.issuingCountry.toUpperCase() : null));
const schemes = useIdentifierSchemes(() => (props.mode === 'add' ? country.value : props.identifier?.issuingCountry ?? null));
const schemeItems = computed(() => (schemes.data?.schemes ?? []).map(scheme => ({
  value: scheme.code,
  label: scheme.primary ? t('huvela.people.identity_persons.identifiers.primary_scheme', { scheme: t(scheme.labelKey) }) : t(scheme.labelKey),
})));
const countries = computed(() => countryOptions(locale.value));

watch(open, (opened) => {
  if (!opened) return;
  form.reset(identifierState({ issuingCountry: props.identifier?.issuingCountry ?? schemes.data?.country ?? '', scheme: props.identifier?.scheme }));
  reason.value = '';
  endOn.value = props.today;
  conflictWith.value = null;
  idempotencyKey = `people:${globalThis.crypto.randomUUID()}`;
});

watch(() => schemes.data, (data) => {
  if (!data || props.mode !== 'add') return;
  if (!form.state.issuingCountry && data.country) form.state.issuingCountry = data.country;
  if (!data.schemes.some(scheme => scheme.code === form.state.scheme)) form.state.scheme = defaultScheme(data.schemes);
});

const add = useAddIdentifier(() => props.personId);
const correct = useCorrectIdentifier(() => props.identifier?.id ?? '');
const end = useEndIdentifier(() => props.identifier?.id ?? '');
const command = computed(() => (props.mode === 'add' ? add : props.mode === 'correct' ? correct : end));

const title = computed(() => t(`huvela.people.identity_persons.identifiers.form.${props.mode}_title`));

async function onSubmit() {
  let saved: Identifier | undefined;
  if (props.mode === 'add') saved = await add.run(identifierPayload(form.state), { idempotencyKey });
  else if (props.mode === 'correct') saved = await correct.run({ value: form.state.value.trim(), reason: reason.value.trim() }, { expectedVersion: props.identifier!.version });
  else saved = await end.run({ on: endOn.value, reason: reason.value.trim() || null }, { expectedVersion: props.identifier!.version });
  if (!saved) {
    const failed = command.value;
    const placed = placeFailure(failed.fields, [...Object.keys(form.state), 'reason', 'on']);
    form.clearErrors();
    if (placed.fields.length > 0) form.setServerErrors(Object.fromEntries(placed.fields.map(field => [field, failed.message ?? ''])));
    if (placed.strip || placed.fields.includes('value')) form.formError.value = failed.message ?? '';
    const other = failed.failure?.params.personId;
    conflictWith.value = typeof other === 'string' ? other : null;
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
    :title="title"
    :form-id="form.id"
    :submit-label="mode === 'end' ? t('huvela.people.identity_persons.identifiers.form.end_submit') : t('huvela.people.identity_persons.form.save')"
    :loading="command.pending"
    :dirty="mode !== 'add' || form.isDirty.value"
  >
    <template #intro>
      {{ t(`huvela.people.identity_persons.identifiers.form.${mode}_intro`) }}
    </template>
    <UForm
      :id="form.id"
      :ref="form.id"
      :schema="mode === 'end' ? undefined : form.schema"
      :state="form.state"
      class="flex flex-col gap-4"
      @submit="onSubmit"
    >
      <template v-if="mode === 'add'">
        <UFormField
          name="issuingCountry"
          :label="t('huvela.people.identity_persons.fields.issuing_country')"
          :description="t('huvela.people.identity_persons.fields.issuing_country_help')"
          required
        >
          <USelectMenu
            v-model="form.state.issuingCountry"
            class="w-full"
            value-key="value"
            :items="countries"
          />
        </UFormField>
        <UFormField
          name="scheme"
          :label="t('huvela.people.identity_persons.fields.scheme')"
          required
        >
          <USelect
            v-model="form.state.scheme"
            class="w-full"
            :items="schemeItems"
          />
        </UFormField>
      </template>
      <UFormField
        v-if="mode !== 'end'"
        name="value"
        :label="mode === 'correct' ? t('huvela.people.identity_persons.fields.right_value') : t('huvela.people.identity_persons.fields.value')"
        required
      >
        <UInput
          v-model="form.state.value"
          class="w-full"
          autocomplete="off"
          spellcheck="false"
        />
      </UFormField>
      <div
        v-if="mode === 'add'"
        class="grid gap-4 @md:grid-cols-2"
      >
        <UFormField
          name="validFrom"
          :label="t('huvela.people.identity_persons.fields.valid_from')"
          :hint="t('huvela.people.identity_persons.form.optional')"
        >
          <UInput
            v-model="form.state.validFrom"
            type="date"
            class="w-full"
          />
        </UFormField>
        <UFormField
          name="validTo"
          :label="t('huvela.people.identity_persons.fields.valid_to')"
          :hint="t('huvela.people.identity_persons.form.optional')"
        >
          <UInput
            v-model="form.state.validTo"
            type="date"
            class="w-full"
          />
        </UFormField>
      </div>
      <UCheckbox
        v-if="mode === 'add'"
        v-model="form.state.verified"
        :label="t('huvela.people.identity_persons.fields.verified_now')"
        :description="t('huvela.people.identity_persons.fields.verified_now_help')"
      />
      <UFormField
        v-if="mode === 'end'"
        name="on"
        :label="t('huvela.people.identity_persons.fields.last_valid_day')"
        required
      >
        <UInput
          v-model="endOn"
          type="date"
          class="w-full"
        />
      </UFormField>
      <UFormField
        v-if="mode !== 'add'"
        name="reason"
        :label="t('huvela.people.identity_persons.fields.reason')"
        :required="mode === 'correct'"
        :hint="mode === 'end' ? t('huvela.people.identity_persons.form.optional') : undefined"
      >
        <UTextarea
          v-model="reason"
          class="w-full"
          :rows="2"
        />
      </UFormField>
      <ImansFormError :message="form.formError.value" />
      <ULink
        v-if="conflictWith"
        :to="`/huvela/people/${conflictWith}`"
        class="text-sm"
      >
        {{ t('huvela.people.identity_persons.identifiers.open_conflict') }}
      </ULink>
    </UForm>
  </ImansFormSlideover>
</template>
