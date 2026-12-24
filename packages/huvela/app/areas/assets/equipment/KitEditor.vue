<script setup lang="ts">
/**
 * Creates or edits a Kit: its name, the work arrangements it applies to, and its Asset Type lines
 * with quantities. Every matching Kit applies; a line repeated across Kits keeps the higher
 * quantity. Other predicates a Kit already has (Legal Entities, sites, units, Jobs) are kept as
 * they are; Work Resource lines are kept too.
 */
import { computed, ref, watch } from 'vue';
import { newIdempotencyKey, useAssetTypes, useEquipmentCommands } from './queries';
import type { KitLine, KitRow } from './types';

const props = withDefaults(defineProps<{ kit?: KitRow | null }>(), { kit: null });
const emit = defineEmits<{ saved: [] }>();
const open = defineModel<boolean>('open', { default: false });

interface LineState {
  assetTypeId: string;
  quantity: number;
}

const ARRANGEMENTS = ['on_site', 'hybrid', 'remote'] as const;

const { t } = useI18n();
const formId = 'assets-kit-editor';
const formError = ref<string | null>(null);
const name = ref('');
const arrangements = ref<string[]>([]);
const lines = ref<LineState[]>([]);
const active = ref(true);
let idempotencyKey = newIdempotencyKey();

watch(open, (opened) => {
  if (!opened) return;
  name.value = props.kit?.name ?? '';
  arrangements.value = [...(props.kit?.predicates.arrangements ?? [])];
  lines.value = (props.kit?.lines ?? []).flatMap(line => (line.kind === 'asset_type' ? [{ assetTypeId: line.assetTypeId, quantity: line.quantity }] : []));
  if (lines.value.length === 0) lines.value = [{ assetTypeId: '', quantity: 1 }];
  active.value = props.kit?.active ?? true;
  formError.value = null;
  idempotencyKey = newIdempotencyKey();
});

const types = useAssetTypes();
const typeItems = computed(() => (types.data ?? []).map(type => ({ value: type.id, label: type.name })));
const arrangementItems = ARRANGEMENTS.map((value): { value: string; label: string } => ({ value, label: t(`huvela.assets.equipment.arrangements.${value}`) }));
const { saveKit } = useEquipmentCommands();

async function onSubmit() {
  const kept: KitLine[] = (props.kit?.lines ?? []).flatMap(line => (line.kind === 'work_resource' ? [{ kind: 'work_resource' as const, workResourceId: line.workResourceId, level: line.level }] : []));
  const input = {
    ...(props.kit ? { id: props.kit.id } : {}),
    name: name.value.trim(),
    predicates: { ...(props.kit?.predicates ?? {}), arrangements: arrangements.value },
    lines: [...lines.value.filter(line => line.assetTypeId !== '').map(line => ({ kind: 'asset_type', assetTypeId: line.assetTypeId, quantity: line.quantity })), ...kept],
    active: active.value,
  };
  const saved = props.kit
    ? await saveKit.run(input, { expectedVersion: props.kit.version })
    : await saveKit.run(input, { idempotencyKey });
  if (!saved) {
    formError.value = saveKit.message ?? null;
    return;
  }
  open.value = false;
  emit('saved');
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="kit ? t('huvela.assets.equipment.kit_form.edit_title') : t('huvela.assets.equipment.kit_form.create_title')"
    :form-id="formId"
    :submit-label="kit ? t('huvela.assets.equipment.form.save') : t('huvela.assets.equipment.form.create')"
    :loading="saveKit.pending"
    :dirty="true"
  >
    <template #intro>
      {{ t('huvela.assets.equipment.kit_form.intro') }}
    </template>
    <form
      :id="formId"
      class="flex flex-col gap-4"
      @submit.prevent="onSubmit"
    >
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
        name="arrangements"
        :label="t('huvela.assets.equipment.fields.arrangements')"
        :description="t('huvela.assets.equipment.kit_form.arrangements_help')"
      >
        <USelectMenu
          v-model="arrangements"
          class="w-full"
          multiple
          value-key="value"
          :items="arrangementItems"
        />
      </UFormField>
      <div
        v-for="(line, index) in lines"
        :key="index"
        class="flex items-end gap-2"
      >
        <UFormField
          :name="`lines.${index}.assetTypeId`"
          :label="t('huvela.assets.equipment.fields.asset_type')"
          class="flex-1"
        >
          <USelect
            v-model="line.assetTypeId"
            class="w-full"
            :items="typeItems"
          />
        </UFormField>
        <UFormField
          :name="`lines.${index}.quantity`"
          :label="t('huvela.assets.equipment.fields.quantity')"
        >
          <UInputNumber
            v-model="line.quantity"
            :min="1"
            :max="50"
          />
        </UFormField>
        <ImansIconButton
          icon="i-lucide-trash-2"
          :label="t('huvela.assets.equipment.kit_form.remove_line')"
          @click="lines.splice(index, 1)"
        />
      </div>
      <UButton
        icon="i-lucide-plus"
        color="neutral"
        variant="outline"
        :label="t('huvela.assets.equipment.kit_form.add_line')"
        @click="lines.push({ assetTypeId: '', quantity: 1 })"
      />
      <UCheckbox
        v-model="active"
        :label="t('huvela.assets.equipment.fields.active')"
      />
      <ImansFormError :message="formError" />
    </form>
  </ImansFormSlideover>
</template>
