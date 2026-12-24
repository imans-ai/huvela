<script setup lang="ts">
/**
 * Creates or edits an Asset Type: the rules of one item of the Asset Type Catalog (tracked one by
 * one or by quantity, returnable, term required, inspected on return, requests need the manager).
 * Personal protective equipment is not modelled here; the form says so.
 */
import { computed, ref, watch } from 'vue';
import { useCatalogOptions } from '../../../kernel/catalog';
import { newIdempotencyKey, useEquipmentCommands } from './queries';
import { type AssetTypeRow, TRACKINGS, type Tracking } from './types';

const props = withDefaults(defineProps<{ type?: AssetTypeRow | null }>(), { type: null });
const emit = defineEmits<{ saved: [] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const formId = 'assets-type-form';
const formError = ref<string | null>(null);
const code = ref('');
const name = ref('');
const tracking = ref<Tracking>('individual');
const classification = ref<'ordinary' | 'protective'>();
const returnable = ref(true);
const termRequired = ref(true);
const inspectionOnReturn = ref(true);
const requiresApproval = ref(false);
const active = ref(true);
let idempotencyKey = newIdempotencyKey();

watch(open, (opened) => {
  if (!opened) return;
  code.value = props.type?.code ?? '';
  name.value = props.type?.name ?? '';
  tracking.value = props.type?.tracking ?? 'individual';
  classification.value = props.type ? 'ordinary' : undefined;
  returnable.value = props.type?.returnable ?? true;
  termRequired.value = props.type?.termRequired ?? true;
  inspectionOnReturn.value = props.type?.inspectionOnReturn ?? true;
  requiresApproval.value = props.type?.requiresApproval ?? false;
  active.value = props.type?.active ?? true;
  formError.value = null;
  idempotencyKey = newIdempotencyKey();
});

const { saveAssetType } = useEquipmentCommands();
const catalog = useCatalogOptions('assets.asset_type');
const codeItems = computed(() => catalog.options.value);

watch(code, (chosen) => {
  if (props.type || name.value.trim() !== '') return;
  name.value = codeItems.value.find(item => item.value === chosen)?.label ?? '';
});
const trackingItems = TRACKINGS.map(value => ({ value, label: t(`huvela.assets.equipment.trackings.${value}`) }));
const classificationItems = computed(() => (['ordinary', 'protective'] as const).map(value => ({ value, label: t(`huvela.assets.equipment.type_form.${value}`) })));

async function onSubmit() {
  if (!classification.value || classification.value === 'protective') return;
  const input = {
    ...(props.type ? { id: props.type.id } : {}),
    code: code.value.trim(),
    name: name.value.trim(),
    tracking: tracking.value,
    classification: classification.value,
    returnable: returnable.value,
    termRequired: termRequired.value,
    inspectionOnReturn: inspectionOnReturn.value,
    requiresApproval: requiresApproval.value,
    active: active.value,
  };
  const saved = props.type
    ? await saveAssetType.run(input, { expectedVersion: props.type.version })
    : await saveAssetType.run(input, { idempotencyKey });
  if (!saved) {
    formError.value = saveAssetType.message ?? null;
    return;
  }
  open.value = false;
  emit('saved');
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="type ? t('huvela.assets.equipment.type_form.edit_title') : t('huvela.assets.equipment.type_form.create_title')"
    :form-id="formId"
    :submit-label="type ? t('huvela.assets.equipment.form.save') : t('huvela.assets.equipment.form.create')"
    :loading="saveAssetType.pending"
    :dirty="true"
  >
    <template #intro>
      {{ t('huvela.assets.equipment.type_form.intro') }}
    </template>
    <form
      :id="formId"
      class="flex flex-col gap-4"
      @submit.prevent="onSubmit"
    >
      <UFormField
        :label="t('huvela.assets.equipment.type_form.classification')"
        required
      >
        <USelect
          v-model="classification"
          :items="classificationItems"
          class="w-full"
        />
      </UFormField>
      <UAlert
        v-if="classification === 'protective'"
        color="warning"
        :title="t('huvela.assets.equipment.errors.protective_type')"
      />
      <UButton
        v-if="classification === 'protective'"
        to="/huvela/safety/equipment"
        variant="link"
        class="self-start"
      >
        {{ t('huvela.assets.equipment.type_form.open_safety') }}
      </UButton>
      <UFormField
        v-if="!type"
        name="code"
        :label="t('huvela.assets.equipment.fields.catalog_code')"
        :description="t('huvela.assets.equipment.type_form.code_help')"
        required
      >
        <USelect
          v-model="code"
          class="w-full"
          :items="codeItems"
        />
      </UFormField>
      <UFormField
        name="name"
        :label="t('huvela.assets.equipment.fields.name')"
        required
      >
        <UInput
          v-model="name"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="tracking"
        :label="t('huvela.assets.equipment.fields.tracking')"
        required
      >
        <USelect
          v-model="tracking"
          class="w-full"
          :items="trackingItems"
        />
      </UFormField>
      <UCheckbox
        v-model="returnable"
        :label="t('huvela.assets.equipment.fields.returnable')"
      />
      <UCheckbox
        v-model="termRequired"
        :label="t('huvela.assets.equipment.fields.term_required')"
      />
      <UCheckbox
        v-model="inspectionOnReturn"
        :label="t('huvela.assets.equipment.fields.inspection_on_return')"
      />
      <UCheckbox
        v-model="requiresApproval"
        :label="t('huvela.assets.equipment.fields.requires_approval')"
      />
      <UCheckbox
        v-model="active"
        :label="t('huvela.assets.equipment.fields.active')"
      />
      <p class="text-sm text-muted">
        {{ t('huvela.assets.equipment.type_form.ppe_note') }}
      </p>
      <ImansFormError :message="formError" />
    </form>
  </ImansFormSlideover>
</template>
