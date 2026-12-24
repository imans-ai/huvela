<script setup lang="ts">
/**
 * What a reservation or a delivery hands over: an available Asset of the line's type, or, for a type
 * tracked by quantity, how many. Only the Custodian's actions show it, so the inventory is read
 * only where the viewer may read it.
 */
import { computed, watch } from 'vue';
import { useAssetTypes, useInventory } from './queries';

const props = defineProps<{
  assetTypeId: string | undefined;
  /** The Asset already reserved for the line, kept as a choice. */
  currentAssetId: string | null | undefined;
  /** Whether a quantity may be given (a delivery), or only an Asset (a reservation). */
  quantityAllowed: boolean;
}>();
const assetId = defineModel<string>('assetId', { required: true });
const quantity = defineModel<number>('quantity', { required: true });
const byQuantity = defineModel<boolean>('byQuantity', { default: false });

const { t } = useI18n();
const types = useAssetTypes();
const available = useInventory(() => ({ assetTypeId: props.assetTypeId, state: 'available' }));

watch(() => types.data, (rows) => {
  byQuantity.value = (rows ?? []).find(type => type.id === props.assetTypeId)?.tracking === 'quantity';
}, { immediate: true });

const assetItems = computed(() => {
  const rows = (available.data ?? []).map(row => ({ value: row.id, label: [row.tag, row.model].filter(Boolean).join(' · ') }));
  const current = props.currentAssetId;
  return current && !rows.some(row => row.value === current) ? [{ value: current, label: t('huvela.assets.equipment.form.reserved_asset') }, ...rows] : rows;
});
</script>

<template>
  <UFormField
    v-if="!byQuantity"
    name="assetId"
    :label="t('huvela.assets.equipment.fields.asset')"
    required
  >
    <USelect
      v-model="assetId"
      class="w-full"
      :items="assetItems"
      :placeholder="t('huvela.assets.equipment.form.choose_asset')"
    />
  </UFormField>
  <UFormField
    v-else-if="quantityAllowed"
    name="quantity"
    :label="t('huvela.assets.equipment.fields.quantity')"
    required
  >
    <UInputNumber
      v-model="quantity"
      class="w-full"
      :min="1"
      :max="50"
    />
  </UFormField>
</template>
