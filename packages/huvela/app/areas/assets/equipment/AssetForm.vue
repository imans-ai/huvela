<script setup lang="ts">
/**
 * Creates or edits an Asset (an individually tracked item): its type, tag, serial number, model and
 * owner Legal Entity. An Asset back from repair or found again is saved as available here.
 */
import { computed, ref, watch } from 'vue';
import { StructurePicker } from '../../../kernel/structure';
import { newIdempotencyKey, useAssetTypes, useEquipmentCommands } from './queries';
import type { AssetRow } from './types';

const props = withDefaults(defineProps<{ asset?: AssetRow | null }>(), { asset: null });
const emit = defineEmits<{ saved: [] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const formId = 'assets-asset-form';
const formError = ref<string | null>(null);
const assetTypeId = ref('');
const tag = ref('');
const serialNumber = ref('');
const model = ref('');
const legalEntityId = ref('');
const notes = ref('');
const restore = ref(false);
let idempotencyKey = newIdempotencyKey();

watch(open, (opened) => {
  if (!opened) return;
  assetTypeId.value = props.asset?.assetTypeId ?? '';
  tag.value = props.asset?.tag ?? '';
  serialNumber.value = props.asset?.serialNumber ?? '';
  model.value = props.asset?.model ?? '';
  legalEntityId.value = props.asset?.legalEntityId ?? '';
  notes.value = props.asset?.notes ?? '';
  restore.value = false;
  formError.value = null;
  idempotencyKey = newIdempotencyKey();
});

const types = useAssetTypes();
const typeItems = computed(() => (types.data ?? []).filter(type => type.tracking === 'individual').map(type => ({ value: type.id, label: type.name })));
const restorable = computed(() => props.asset?.state === 'in_repair' || props.asset?.state === 'missing');
const { saveAsset } = useEquipmentCommands();

async function onSubmit() {
  const input = {
    ...(props.asset ? { id: props.asset.id } : {}),
    assetTypeId: assetTypeId.value,
    tag: tag.value.trim(),
    serialNumber: serialNumber.value.trim() || null,
    model: model.value.trim() || null,
    legalEntityId: legalEntityId.value,
    notes: notes.value.trim() || null,
    ...(restore.value ? { state: 'available' } : {}),
  };
  const saved = props.asset
    ? await saveAsset.run(input, { expectedVersion: props.asset.version })
    : await saveAsset.run(input, { idempotencyKey });
  if (!saved) {
    formError.value = saveAsset.message ?? null;
    return;
  }
  open.value = false;
  emit('saved');
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="asset ? t('huvela.assets.equipment.asset_form.edit_title') : t('huvela.assets.equipment.asset_form.create_title')"
    :form-id="formId"
    :submit-label="asset ? t('huvela.assets.equipment.form.save') : t('huvela.assets.equipment.form.create')"
    :loading="saveAsset.pending"
    :dirty="true"
  >
    <template #intro>
      {{ t('huvela.assets.equipment.asset_form.intro') }}
    </template>
    <form
      :id="formId"
      class="flex flex-col gap-4"
      @submit.prevent="onSubmit"
    >
      <UFormField
        name="assetTypeId"
        :label="t('huvela.assets.equipment.fields.asset_type')"
        required
      >
        <USelect
          v-model="assetTypeId"
          class="w-full"
          :items="typeItems"
        />
      </UFormField>
      <UFormField
        name="tag"
        :label="t('huvela.assets.equipment.fields.tag')"
        :description="t('huvela.assets.equipment.asset_form.tag_help')"
        required
      >
        <UInput
          v-model="tag"
          class="w-full"
          autocomplete="off"
        />
      </UFormField>
      <UFormField
        name="serialNumber"
        :label="t('huvela.assets.equipment.fields.serial_number')"
        :hint="t('huvela.assets.equipment.form.optional')"
      >
        <UInput
          v-model="serialNumber"
          class="w-full"
          autocomplete="off"
        />
      </UFormField>
      <UFormField
        name="model"
        :label="t('huvela.assets.equipment.fields.model')"
        :hint="t('huvela.assets.equipment.form.optional')"
      >
        <UInput
          v-model="model"
          class="w-full"
        />
      </UFormField>
      <StructurePicker
        v-model="legalEntityId"
        kind="legal_entity"
        name="legalEntityId"
        :label="t('huvela.assets.equipment.fields.owner')"
        required
      />
      <UFormField
        name="notes"
        :label="t('huvela.assets.equipment.fields.notes')"
        :hint="t('huvela.assets.equipment.form.optional')"
      >
        <UTextarea
          v-model="notes"
          class="w-full"
          :rows="2"
        />
      </UFormField>
      <UFormField
        v-if="restorable"
        name="state"
      >
        <UCheckbox
          v-model="restore"
          :label="t('huvela.assets.equipment.asset_form.restore')"
        />
      </UFormField>
      <ImansFormError :message="formError" />
    </form>
  </ImansFormSlideover>
</template>
