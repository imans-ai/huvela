<script setup lang="ts">
/**
 * Creates or edits a Work Location in a slideover, on the pattern of `LegalEntityForm`. A Work
 * Location may belong to an Establishment or to none (remote work); its own jurisdiction and time
 * zone are optional and, when given, win over the Establishment's.
 */
import { computed, watch } from 'vue';
import { useHuvelaCommand } from '../screens';
import AddressFields from './AddressFields.vue';
import { newIdempotencyKey, showFailure } from './failure';
import {
  WORK_LOCATION_KINDS, type WorkLocationRow, timeZoneNames, workLocationInput, workLocationSchema, workLocationState,
} from './forms';
import StructurePicker from './StructurePicker.vue';

const props = withDefaults(defineProps<{ workLocation?: WorkLocationRow | null }>(), { workLocation: null });
const emit = defineEmits<{ saved: [workLocation: WorkLocationRow] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const editing = computed(() => Boolean(props.workLocation));
const form = useImansForm(workLocationSchema, workLocationState(props.workLocation));
let idempotencyKey = newIdempotencyKey();

watch(open, (opened) => {
  if (!opened) return;
  form.reset(workLocationState(props.workLocation));
  idempotencyKey = newIdempotencyKey();
});

const kindItems = computed(() => WORK_LOCATION_KINDS.map(kind => ({ value: kind, label: t(`huvela.structure.work_location_kinds.${kind}`) })));
const zones = timeZoneNames();

type Body = ReturnType<typeof workLocationInput>;
const create = useHuvelaCommand<Body, WorkLocationRow>('POST', '/api/huvela/ui/structure/work-locations');
const change = useHuvelaCommand<Body, WorkLocationRow>('PATCH', () => `/api/huvela/ui/structure/work-locations/${props.workLocation?.id ?? ''}`);
const pending = computed(() => create.pending || change.pending);

async function onSubmit() {
  const command = editing.value ? change : create;
  const saved = editing.value
    ? await change.run(workLocationInput(form.state), { expectedVersion: props.workLocation!.version })
    : await create.run(workLocationInput(form.state), { idempotencyKey });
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
    :title="editing ? t('huvela.structure.work_locations.form.edit_title') : t('huvela.structure.work_locations.form.create_title')"
    :form-id="form.id"
    :submit-label="editing ? t('huvela.structure.form.save') : t('huvela.structure.form.create')"
    :loading="pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ t('huvela.structure.work_locations.form.intro') }}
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
        v-model="form.state.establishmentId"
        kind="establishment"
        name="establishmentId"
        :label="t('huvela.structure.fields.establishment')"
        :none-label="t('huvela.structure.work_locations.form.no_establishment')"
      />
      <UFormField
        name="kind"
        :label="t('huvela.structure.fields.kind')"
        required
      >
        <USelect
          v-model="form.state.kind"
          class="w-full"
          :items="kindItems"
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
      <div class="grid grid-cols-1 gap-4 @md:grid-cols-3">
        <UFormField
          name="country"
          :label="t('huvela.structure.fields.country')"
          :hint="t('huvela.structure.fields.optional')"
        >
          <UInput
            v-model="form.state.country"
            class="w-full"
            maxlength="2"
          />
        </UFormField>
        <UFormField
          name="subdivision"
          :label="t('huvela.structure.fields.subdivision')"
          :hint="t('huvela.structure.fields.optional')"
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
        :description="t('huvela.structure.fields.work_location_time_zone_help')"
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
