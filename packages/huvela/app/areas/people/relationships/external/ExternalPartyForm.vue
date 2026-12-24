<script setup lang="ts">
/**
 * Saves an External Party in a slideover: a new one, or changes to `party` (with the version it
 * was read at). Organisation or individual, name, country, tax ID (the type offered by the
 * country's rules; checked on the server), roles and a contact. A role that contracts rely on
 * cannot be removed; the server says which.
 */
import { computed, watch } from 'vue';
import { z } from 'zod';
import { useIdentifierKinds } from '../../../../kernel/structure';
import { placeFailure } from '../../identity/persons/types';
import { useChangeExternalParty, useCreateExternalParty } from './queries';
import { EXTERNAL_PARTY_ROLES, EXTERNAL_PARTY_TYPES, type ExternalParty, type ExternalPartyRole, type ExternalPartyType } from './types';

const props = defineProps<{ party: ExternalParty | null }>();
const emit = defineEmits<{ saved: [party: ExternalParty] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();

const schema = z.object({
  type: z.enum(EXTERNAL_PARTY_TYPES),
  name: z.string().trim().min(1).max(200),
  country: z.string().trim().length(2),
  taxIdKind: z.string().max(40),
  taxId: z.string().max(40),
  roles: z.array(z.enum(EXTERNAL_PARTY_ROLES)).min(1),
  contactEmail: z.string().max(254),
  contactPhone: z.string().max(40),
});

/** Plain strings for the radio and checkbox groups; narrowed to the closed lists when sent. */
interface PartyState {
  type: (typeof EXTERNAL_PARTY_TYPES)[number];
  name: string;
  country: string;
  taxIdKind: string;
  taxId: string;
  roles: (typeof EXTERNAL_PARTY_ROLES)[number][];
  contactEmail: string;
  contactPhone: string;
}

const initial = (): PartyState => ({
  type: props.party?.type ?? 'organization',
  name: props.party?.name ?? '',
  country: props.party?.country ?? 'BR',
  taxIdKind: props.party?.taxIdKind ?? '',
  taxId: props.party?.taxIdFormatted ?? props.party?.taxId ?? '',
  roles: [...(props.party?.roles ?? [])],
  contactEmail: props.party?.contactEmail ?? '',
  contactPhone: props.party?.contactPhone ?? '',
});

const form = useImansForm(schema, initial());
let idempotencyKey = '';

watch(open, (opened) => {
  if (!opened) return;
  form.reset(initial());
  idempotencyKey = `people:${globalThis.crypto.randomUUID()}`;
});

const kinds = useIdentifierKinds(() => form.state.country);
/** The tax ID types of an organisation in the chosen country; an individual's type is left to the server. */
const kindItems = computed(() => (form.state.type === 'organization' ? kinds.data?.legalEntity ?? [] : []).map(kind => ({ value: kind.code, label: t(kind.labelKey) })));
watch(kindItems, (items) => {
  if (items.length === 0) return;
  if (!items.some(item => item.value === form.state.taxIdKind)) form.state.taxIdKind = items[0]?.value ?? '';
}, { immediate: true });

const typeItems = computed(() => EXTERNAL_PARTY_TYPES.map(value => ({ value, label: t(`huvela.people.relationships_external.types.${value}`) })));
const roleItems = computed(() => EXTERNAL_PARTY_ROLES.map(value => ({ value, label: t(`huvela.people.relationships_external.roles.${value}`) })));

const create = useCreateExternalParty();
const change = useChangeExternalParty(() => props.party?.id ?? '');
const command = computed(() => (props.party ? change : create));

async function onSubmit() {
  const type: ExternalPartyType = form.state.type === 'natural_person' ? 'natural_person' : 'organization';
  const roles: ExternalPartyRole[] = EXTERNAL_PARTY_ROLES.filter(role => form.state.roles.includes(role));
  const payload = {
    type,
    name: form.state.name.trim(),
    country: form.state.country.trim().toUpperCase(),
    taxIdKind: form.state.taxIdKind.trim() || null,
    taxId: form.state.taxId.trim() || null,
    roles,
    contactEmail: form.state.contactEmail.trim() || null,
    contactPhone: form.state.contactPhone.trim() || null,
  };
  const saved = props.party
    ? await change.run(payload, { expectedVersion: props.party.version })
    : await create.run(payload, { idempotencyKey });
  if (!saved) {
    const placed = placeFailure(command.value.fields, Object.keys(form.state));
    form.clearErrors();
    if (placed.fields.length > 0) form.setServerErrors(Object.fromEntries(placed.fields.map(field => [field, command.value.message ?? ''])));
    if (placed.strip) form.formError.value = command.value.message ?? '';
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
    :title="party ? t('huvela.people.relationships_external.parties.edit_title') : t('huvela.people.relationships_external.parties.new')"
    :form-id="form.id"
    :submit-label="party ? t('huvela.people.relationships_external.parties.form.submit_edit') : t('huvela.people.relationships_external.parties.form.submit_new')"
    :loading="command.pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ t('huvela.people.relationships_external.parties.form.intro') }}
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
        name="type"
        :label="t('huvela.people.relationships_external.parties.form.type')"
        required
      >
        <URadioGroup
          v-model="form.state.type"
          orientation="horizontal"
          :items="typeItems"
        />
      </UFormField>
      <UFormField
        name="name"
        :label="t('huvela.people.relationships_external.parties.form.name')"
        required
      >
        <UInput
          v-model="form.state.name"
          class="w-full"
          autocomplete="off"
        />
      </UFormField>
      <UFormField
        name="country"
        :label="t('huvela.people.relationships_external.parties.form.country')"
        :description="t('huvela.people.relationships_external.parties.form.country_help')"
        required
      >
        <UInput
          v-model="form.state.country"
          class="w-full"
          maxlength="2"
          autocomplete="off"
        />
      </UFormField>
      <div class="grid gap-4 @md:grid-cols-2">
        <UFormField
          v-if="kindItems.length > 1"
          name="taxIdKind"
          :label="t('huvela.people.relationships_external.parties.form.tax_id_kind')"
        >
          <USelect
            v-model="form.state.taxIdKind"
            class="w-full"
            :items="kindItems"
          />
        </UFormField>
        <UFormField
          name="taxId"
          :label="t('huvela.people.relationships_external.parties.form.tax_id')"
          :hint="t('huvela.people.relationships_external.parties.form.optional')"
        >
          <UInput
            v-model="form.state.taxId"
            class="w-full"
            autocomplete="off"
            spellcheck="false"
          />
        </UFormField>
      </div>
      <UFormField
        name="roles"
        :label="t('huvela.people.relationships_external.parties.form.roles')"
        :description="t('huvela.people.relationships_external.parties.form.roles_help')"
        required
      >
        <UCheckboxGroup
          v-model="form.state.roles"
          :items="roleItems"
        />
      </UFormField>
      <div class="grid gap-4 @md:grid-cols-2">
        <UFormField
          name="contactEmail"
          :label="t('huvela.people.relationships_external.parties.form.contact_email')"
          :hint="t('huvela.people.relationships_external.parties.form.optional')"
        >
          <UInput
            v-model="form.state.contactEmail"
            type="email"
            autocomplete="off"
            class="w-full"
          />
        </UFormField>
        <UFormField
          name="contactPhone"
          :label="t('huvela.people.relationships_external.parties.form.contact_phone')"
          :hint="t('huvela.people.relationships_external.parties.form.optional')"
        >
          <UInput
            v-model="form.state.contactPhone"
            type="tel"
            autocomplete="off"
            class="w-full"
          />
        </UFormField>
      </div>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>
