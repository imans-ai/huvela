<script setup lang="ts">
/**
 * Creates or edits a Legal Entity in a slideover: the working example of the screens' form pattern
 * (`app/kernel/screens/README.md`, "Changing").
 *
 * - `useImansForm` holds the state, the client schema (the route's shape) and dirty tracking.
 * - `useHuvelaCommand` runs the route; a create sends an idempotency key (one per opened form), an
 *   edit sends the version it was opened on, so a concurrent change is a conflict, not a silent
 *   overwrite.
 * - A refusal lands on the fields it names, or in `ImansFormError` (`showFailure`); the input stays.
 * - The identifier kinds come from the country's pack; the choice is hidden while there is one.
 */
import { computed, watch } from 'vue';
import { useHuvelaCommand } from '../screens';
import { browserTimeZone, newIdempotencyKey, showFailure } from './failure';
import { type LegalEntityRow, legalEntityInput, legalEntitySchema, legalEntityState, timeZoneNames } from './forms';
import { useIdentifierKinds } from './queries';

const props = withDefaults(defineProps<{ entity?: LegalEntityRow | null }>(), { entity: null });
const emit = defineEmits<{ saved: [entity: LegalEntityRow] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const editing = computed(() => Boolean(props.entity));
const form = useImansForm(legalEntitySchema, legalEntityState(props.entity, { timeZone: browserTimeZone() }));
let idempotencyKey = newIdempotencyKey();

watch(open, (opened) => {
  if (!opened) return;
  form.reset(legalEntityState(props.entity, { timeZone: browserTimeZone() }));
  idempotencyKey = newIdempotencyKey();
});

const kinds = useIdentifierKinds(() => form.state.country);
const kindItems = computed(() => (kinds.data?.legalEntity ?? []).map(kind => ({ value: kind.code, label: t(kind.labelKey) })));
const zones = timeZoneNames();

const create = useHuvelaCommand<ReturnType<typeof legalEntityInput>, LegalEntityRow>('POST', '/api/huvela/ui/structure/legal-entities');
const change = useHuvelaCommand<ReturnType<typeof legalEntityInput>, LegalEntityRow>('PATCH', () => `/api/huvela/ui/structure/legal-entities/${props.entity?.id ?? ''}`);
const pending = computed(() => create.pending || change.pending);

async function onSubmit() {
  const command = editing.value ? change : create;
  const saved = editing.value
    ? await change.run(legalEntityInput(form.state, true), { expectedVersion: props.entity!.version })
    : await create.run(legalEntityInput(form.state, false), { idempotencyKey });
  if (!saved) {
    showFailure(form, command, Object.keys(form.state));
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
    :title="editing ? t('huvela.structure.legal_entities.form.edit_title') : t('huvela.structure.legal_entities.form.create_title')"
    :form-id="form.id"
    :submit-label="editing ? t('huvela.structure.form.save') : t('huvela.structure.form.create')"
    :loading="pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ t('huvela.structure.legal_entities.form.intro') }}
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
        v-if="!editing"
        name="country"
        :label="t('huvela.structure.fields.country')"
        :description="t('huvela.structure.fields.country_help')"
        required
      >
        <UInput
          v-model="form.state.country"
          class="w-full"
          maxlength="2"
          autocomplete="country"
        />
      </UFormField>
      <UFormField
        v-if="kindItems.length > 1"
        name="taxIdKind"
        :label="t('huvela.structure.fields.tax_id_kind')"
      >
        <USelect
          v-model="form.state.taxIdKind"
          class="w-full"
          :items="kindItems"
        />
      </UFormField>
      <UFormField
        name="taxId"
        :label="t('huvela.structure.fields.tax_id')"
        required
      >
        <UInput
          v-model="form.state.taxId"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="legalName"
        :label="t('huvela.structure.fields.legal_name')"
        required
      >
        <UInput
          v-model="form.state.legalName"
          class="w-full"
          autocomplete="organization"
        />
      </UFormField>
      <UFormField
        name="tradeName"
        :label="t('huvela.structure.fields.trade_name')"
        :hint="t('huvela.structure.fields.optional')"
      >
        <UInput
          v-model="form.state.tradeName"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="currency"
        :label="t('huvela.structure.fields.currency')"
        :description="t('huvela.structure.fields.currency_help')"
        required
      >
        <UInput
          v-model="form.state.currency"
          class="w-full"
          maxlength="3"
        />
      </UFormField>
      <UFormField
        name="timeZone"
        :label="t('huvela.structure.fields.time_zone')"
        :description="t('huvela.structure.fields.time_zone_help')"
        required
      >
        <USelectMenu
          v-model="form.state.timeZone"
          class="w-full"
          :items="zones"
        />
      </UFormField>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>
