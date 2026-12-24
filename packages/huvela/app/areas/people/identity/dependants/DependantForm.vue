<script setup lang="ts">
/**
 * Records a Dependant in a slideover: HR saves it on a Person Record (applied at once, with an
 * optional Identifier); the person proposes one of their own on "My record" (it waits for HR's
 * decision) or sends a returned proposal again. Only the minimum is asked: a name, a birth date
 * and the relation from the country's list.
 */
import { computed, ref, watch } from 'vue';
import { countryOptions, useIdentifierSchemes } from '../persons';
import { useProposeDependant, useSaveDependant } from './queries';
import type { Dependant, DependantsMode } from './types';

const props = withDefaults(defineProps<{
  mode: DependantsMode;
  personId: string;
  relations: readonly { readonly code: string; readonly labelKey: string }[];
  dependant?: Dependant | null;
}>(), {
  dependant: null,
});
const emit = defineEmits<{ saved: [] }>();
const open = defineModel<boolean>('open', { default: false });

const { t, locale } = useI18n();
const formId = 'identity-dependants-dependant';
const name = ref('');
const birthDate = ref('');
const relation = ref('');
const identifierCountry = ref('');
const identifierScheme = ref('');
const identifierValue = ref('');
const formError = ref<string | null>(null);
let idempotencyKey = '';

const relationItems = computed(() => props.relations.map(item => ({ value: item.code, label: t(item.labelKey) })));
const countries = computed(() => countryOptions(locale.value));
const schemes = useIdentifierSchemes(() => (props.mode === 'hr' && identifierCountry.value.length === 2 ? identifierCountry.value : null));
const schemeItems = computed(() => (schemes.data?.schemes ?? []).map(scheme => ({ value: scheme.code, label: t(scheme.labelKey) })));

watch(open, (opened) => {
  if (!opened) return;
  name.value = props.dependant?.name ?? '';
  birthDate.value = props.dependant?.birthDate ?? '';
  relation.value = props.dependant?.relation ?? props.relations[0]?.code ?? '';
  identifierCountry.value = props.dependant?.identifier?.country ?? schemes.data?.country ?? '';
  identifierScheme.value = props.dependant?.identifier?.scheme ?? '';
  identifierValue.value = props.dependant?.identifier?.value ?? '';
  formError.value = null;
  idempotencyKey = `people:${globalThis.crypto.randomUUID()}`;
});

const save = useSaveDependant(() => props.personId);
const propose = useProposeDependant();
const command = computed(() => (props.mode === 'hr' ? save : propose));

const title = computed(() => {
  if (props.mode === 'self') return t(props.dependant ? 'huvela.people.identity_dependants.form.resend_title' : 'huvela.people.identity_dependants.form.propose_title');
  return t(props.dependant ? 'huvela.people.identity_dependants.form.edit_title' : 'huvela.people.identity_dependants.form.add_title');
});

async function onSubmit() {
  const identifier = props.mode === 'hr' && identifierValue.value.trim()
    ? { scheme: identifierScheme.value, issuingCountry: identifierCountry.value, value: identifierValue.value.trim() }
    : null;
  const payload = {
    id: props.dependant?.id ?? null,
    name: name.value.trim(),
    birthDate: birthDate.value || null,
    relation: relation.value,
    identifier,
  };
  const options = props.dependant ? { expectedVersion: props.dependant.version } : { idempotencyKey };
  const saved = await command.value.run(payload, options);
  if (!saved) {
    formError.value = command.value.message ?? null;
    return;
  }
  open.value = false;
  emit('saved');
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="title"
    :form-id="formId"
    :submit-label="mode === 'self' ? t('huvela.people.identity_dependants.form.propose_submit') : t('huvela.people.identity_dependants.form.save')"
    :loading="command.pending"
    :dirty="true"
  >
    <template #intro>
      {{ mode === 'self' ? t('huvela.people.identity_dependants.form.propose_intro') : t('huvela.people.identity_dependants.form.add_intro') }}
    </template>
    <form
      :id="formId"
      class="flex flex-col gap-4"
      @submit.prevent="onSubmit"
    >
      <UFormField
        name="name"
        :label="t('huvela.people.identity_dependants.fields.name')"
        required
      >
        <UInput
          v-model="name"
          class="w-full"
          autocomplete="off"
        />
      </UFormField>
      <UFormField
        name="birthDate"
        :label="t('huvela.people.identity_dependants.fields.birth_date')"
      >
        <UInput
          v-model="birthDate"
          type="date"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="relation"
        :label="t('huvela.people.identity_dependants.fields.relation')"
        required
      >
        <USelect
          v-model="relation"
          class="w-full"
          :items="relationItems"
        />
      </UFormField>
      <fieldset
        v-if="mode === 'hr'"
        class="flex flex-col gap-4"
      >
        <legend class="mb-2 text-sm font-medium text-highlighted">
          {{ t('huvela.people.identity_dependants.fields.identifier') }}
        </legend>
        <p class="text-sm text-muted">
          {{ t('huvela.people.identity_dependants.fields.identifier_help') }}
        </p>
        <UFormField
          name="identifier.issuingCountry"
          :label="t('huvela.people.identity_dependants.fields.issuing_country')"
        >
          <USelectMenu
            v-model="identifierCountry"
            class="w-full"
            value-key="value"
            :items="countries"
          />
        </UFormField>
        <UFormField
          name="identifier.scheme"
          :label="t('huvela.people.identity_dependants.fields.scheme')"
        >
          <USelect
            v-model="identifierScheme"
            class="w-full"
            :items="schemeItems"
          />
        </UFormField>
        <UFormField
          name="identifier.value"
          :label="t('huvela.people.identity_dependants.fields.identifier_value')"
        >
          <UInput
            v-model="identifierValue"
            class="w-full"
            autocomplete="off"
            spellcheck="false"
          />
        </UFormField>
      </fieldset>
      <ImansFormError :message="formError" />
    </form>
  </ImansFormSlideover>
</template>
