<script setup lang="ts">
/**
 * Creates or edits an Establishment in a slideover, on the pattern of `LegalEntityForm`. The
 * registration number is fixed once created; name, address, jurisdiction and time zone change from
 * a date, so an edit asks from when the new values hold (today when left empty) and a past date
 * keeps reading the old ones.
 */
import { computed, watch } from 'vue';
import { useHuvelaCommand } from '../screens';
import AddressFields from './AddressFields.vue';
import { newIdempotencyKey, showFailure } from './failure';
import {
  type EstablishmentRow, establishmentChange, establishmentInput, establishmentSchema, establishmentState, timeZoneNames,
} from './forms';
import { useIdentifierKinds, useStructureChoices } from './queries';
import StructurePicker from './StructurePicker.vue';

const props = withDefaults(defineProps<{ establishment?: EstablishmentRow | null }>(), { establishment: null });
const emit = defineEmits<{ saved: [establishment: EstablishmentRow] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const editing = computed(() => Boolean(props.establishment));
const form = useImansForm(establishmentSchema, establishmentState(props.establishment));
let idempotencyKey = newIdempotencyKey();

watch(open, (opened) => {
  if (!opened) return;
  form.reset(establishmentState(props.establishment));
  idempotencyKey = newIdempotencyKey();
});

const choices = useStructureChoices();
const country = computed(() => props.establishment?.country
  ?? choices.data?.legalEntities.find(entity => entity.id === form.state.legalEntityId)?.country
  ?? '');
const kinds = useIdentifierKinds(country);
const kindItems = computed(() => (kinds.data?.establishment ?? []).map(kind => ({ value: kind.code, label: t(kind.labelKey) })));
const zones = timeZoneNames();

const create = useHuvelaCommand<ReturnType<typeof establishmentInput>, EstablishmentRow>('POST', '/api/huvela/ui/structure/establishments');
const change = useHuvelaCommand<ReturnType<typeof establishmentChange>, EstablishmentRow>('PATCH', () => `/api/huvela/ui/structure/establishments/${props.establishment?.id ?? ''}`);
const pending = computed(() => create.pending || change.pending);

async function onSubmit() {
  const command = editing.value ? change : create;
  const saved = editing.value
    ? await change.run(establishmentChange(form.state), { expectedVersion: props.establishment!.version })
    : await create.run(establishmentInput(form.state), { idempotencyKey });
  if (!saved) {
    showFailure(form, command, [...Object.keys(form.state), 'from', 'openedOn']);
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
    :title="editing ? t('huvela.structure.establishments.form.edit_title') : t('huvela.structure.establishments.form.create_title')"
    :form-id="form.id"
    :submit-label="editing ? t('huvela.structure.form.save') : t('huvela.structure.form.create')"
    :loading="pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ editing ? t('huvela.structure.establishments.form.edit_intro') : t('huvela.structure.establishments.form.create_intro') }}
    </template>
    <UForm
      :id="form.id"
      :ref="form.id"
      :schema="form.schema"
      :state="form.state"
      class="flex flex-col gap-4"
      @submit="onSubmit"
    >
      <StructurePicker
        v-if="!editing"
        v-model="form.state.legalEntityId"
        kind="legal_entity"
        name="legalEntityId"
        :label="t('huvela.structure.fields.legal_entity')"
        required
      />
      <template v-if="!editing">
        <UFormField
          v-if="kindItems.length > 1"
          name="registrationKind"
          :label="t('huvela.structure.fields.registration_kind')"
        >
          <USelect
            v-model="form.state.registrationKind"
            class="w-full"
            :items="kindItems"
          />
        </UFormField>
        <UFormField
          name="registrationNumber"
          :label="t('huvela.structure.fields.registration_number')"
          required
        >
          <UInput
            v-model="form.state.registrationNumber"
            class="w-full"
          />
        </UFormField>
      </template>
      <p
        v-else
        class="text-sm text-muted"
      >
        {{ t('huvela.structure.establishments.form.registration', { number: establishment!.registrationFormatted }) }}
      </p>
      <UFormField
        name="date"
        :label="editing ? t('huvela.structure.fields.effective_from') : t('huvela.structure.fields.opened_on')"
        :description="editing ? t('huvela.structure.fields.effective_from_help') : t('huvela.structure.fields.opened_on_help')"
      >
        <UInput
          v-model="form.state.date"
          class="w-full"
          type="date"
        />
      </UFormField>
      <UFormField
        name="name"
        :label="t('huvela.structure.fields.name')"
        required
      >
        <UInput
          v-model="form.state.name"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="headOffice"
        :description="t('huvela.structure.fields.head_office_help')"
      >
        <USwitch
          v-model="form.state.headOffice"
          :label="t('huvela.structure.fields.head_office')"
        />
      </UFormField>
      <div class="grid grid-cols-1 gap-4 @md:grid-cols-2">
        <UFormField
          name="subdivision"
          :label="t('huvela.structure.fields.subdivision')"
          :description="t('huvela.structure.fields.subdivision_help')"
        >
          <UInput
            v-model="form.state.subdivision"
            class="w-full"
          />
        </UFormField>
        <UFormField
          name="municipalityCode"
          :label="t('huvela.structure.fields.municipality_code')"
          :hint="t('huvela.structure.fields.optional')"
        >
          <UInput
            v-model="form.state.municipalityCode"
            class="w-full"
          />
        </UFormField>
      </div>
      <UFormField
        name="timeZone"
        :label="t('huvela.structure.fields.time_zone')"
        :description="t('huvela.structure.fields.establishment_time_zone_help')"
      >
        <USelectMenu
          v-model="form.state.timeZone"
          class="w-full"
          :items="zones"
        />
      </UFormField>
      <AddressFields v-model:address="form.state.address" />
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>
